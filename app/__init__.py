import os,json,secrets,re
from pathlib import Path
from datetime import date,datetime
from decimal import Decimal
from functools import wraps
import pyodbc
from dotenv import load_dotenv
from flask import Flask,request,jsonify,session,render_template,send_from_directory
from werkzeug.security import check_password_hash,generate_password_hash

ROOT=Path(__file__).resolve().parent.parent
SCHEMA=json.loads((ROOT/'app/schema.json').read_text(encoding='utf-8'))
load_dotenv(ROOT/'.env')
from .db import connect,database_name,DatabaseConnectionError
def rows(cur):
    if not cur.description:return []
    return [dict(zip([c[0] for c in cur.description],[float(v) if isinstance(v,Decimal) else v.isoformat() if isinstance(v,(date,datetime)) else v for v in row])) for row in cur.fetchall()]
def query(sql,params=()):
    c=connect()
    try:return rows(c.cursor().execute(sql,params))
    finally:c.close()
def mutate(sql,params=()):
    c=connect()
    try:
        cur=c.cursor().execute(sql,params)
        while not cur.description and cur.nextset():pass
        result=rows(cur); c.commit();return result
    except: c.rollback();raise
    finally:c.close()
def create_app(test_config=None):
    app=Flask(__name__,template_folder='../templates',static_folder='../static')
    app.config.update(SECRET_KEY=os.getenv('SECRET_KEY') or secrets.token_hex(32),SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SAMESITE='Lax',MAX_CONTENT_LENGTH=256*1024)
    if test_config:app.config.update(test_config)
    def access(*roles):
        def dec(fn):
            @wraps(fn)
            def wrap(*a,**kw):
                if not session.get('uid'):return jsonify(error='Sign in first.'),401
                u=query('SELECT role,is_active FROM dbo.Users WHERE user_id=?',(session['uid'],))
                if not u or not u[0]['is_active']:session.clear();return jsonify(error='Account is inactive.'),403
                session['role']=u[0]['role']
                if roles and session['role'] not in roles:return jsonify(error='This action requires an authorized staff role.'),403
                return fn(*a,**kw)
            return wrap
        return dec
    @app.before_request
    def csrf_check():
        if request.path.startswith('/api/') and request.method in ('POST','PUT','DELETE'):
            if not secrets.compare_digest(request.headers.get('X-CSRF-Token',''),session.get('csrf','!')):return jsonify(error='Refresh the page and retry (CSRF token).'),403
    @app.after_request
    def headers(r):
        r.headers['X-Content-Type-Options']='nosniff';r.headers['X-Frame-Options']='DENY';r.headers['Cache-Control']='no-store';return r
    @app.errorhandler(pyodbc.Error)
    def db_error(e):
        app.logger.warning('Database operation failed: %s',str(e))
        s=str(e)
        friendly='Database operation failed. Check the values, relationships and SQL Server connection.'
        if isinstance(e,DatabaseConnectionError):return jsonify(error=s.split('\n')[0]+' See the black console window for the fix.'),503
        for msg in ['Stock requires','The request camp','Duplicate reference','Allocation requires','Allocation exceeds','Allocation lines','Delivered allocations','Delivery exceeds','Delivery records','Cancellation reason','Approved allocation','From date','Invalid reporting']:
            if msg in s:friendly=s[s.index(msg):].split('(510')[0].split('(511')[0].strip();break
        if 'UNIQUE' in s or 'duplicate key' in s:friendly='That unique record already exists (CNIC, code, email or role).'
        if 'CHECK constraint' in s:friendly='Invalid quantity or field value. Stock cannot go negative and quantities must stay within their limits.'
        if 'FOREIGN KEY' in s:friendly='A linked record is missing, or this record is still used elsewhere.'
        return jsonify(error=friendly),400
    @app.errorhandler(ValueError)
    def bad(e):return jsonify(error=str(e)),400
    @app.get('/')
    @app.get('/admin')
    @app.get('/families')
    @app.get('/donors')
    @app.get('/volunteers')
    @app.get('/relief-team')
    def home():
        session.setdefault('csrf',secrets.token_hex(24));return render_template('index.html',csrf=session['csrf'])
    @app.get('/api/session')
    def me():return jsonify(user={'id':session['uid'],'name':session['name'],'role':session['role']} if session.get('uid') else None)
    @app.post('/api/login')
    def login():
        d=request.get_json();identifier=str(d.get('username','')).strip()
        if not identifier:raise ValueError('Enter your username or email.')
        if '@' in identifier and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',identifier):raise ValueError('Enter a valid email address or username.')
        u=query('SELECT * FROM dbo.Users WHERE username=? OR email=?',(identifier,identifier))
        if not u or not u[0]['is_active'] or not check_password_hash(u[0]['password_hash'],d.get('password','')):return jsonify(error='Incorrect username or password.'),401
        u=u[0];session.update(uid=u['user_id'],name=u['full_name'],role=u['role'])
        mutate('UPDATE dbo.Users SET last_login=SYSDATETIME() WHERE user_id=?',(u['user_id'],));return me()
    @app.post('/api/logout')
    def logout():
        csrf=session.get('csrf');session.clear();session['csrf']=csrf;return jsonify(ok=True)
    @app.get('/api/schema')
    @access('Admin','NGOStaff')
    def schema():
        safe=json.loads(json.dumps(SCHEMA))
        for f in safe['Users']['fields']:
            if f['name']=='password_hash':f['name']='password';f['type']='PASSWORD'
        return jsonify(safe)
    @app.get('/api/dashboard')
    @access()
    def dashboard():
        donor=session['role'] in ('Donor','Family','Volunteer')
        return jsonify(counts=query("SELECT (SELECT COUNT(*) FROM dbo.Families) families,(SELECT COUNT(*) FROM dbo.Aid_Requests WHERE status='Pending') pending_requests,(SELECT COUNT(*) FROM dbo.Relief_Camps WHERE status='Active') active_camps,(SELECT COUNT(*) FROM dbo.Distributions) deliveries")[0],stock=query('SELECT TOP 6 * FROM dbo.vw_Stock ORDER BY low_stock DESC,quantity_available'),requests=[] if donor else query('SELECT TOP 8 request_id,request_no,head_name,camp_name,priority,status,request_date FROM dbo.vw_RequestProgress GROUP BY request_id,request_no,head_name,camp_name,priority,status,request_date ORDER BY request_date ASC,request_id ASC'),recent=[] if donor else query('SELECT TOP 6 * FROM dbo.vw_DistributionHistory ORDER BY delivered_on DESC'))
    @app.get('/api/records/Aid_Requests/<int:rid>/details')
    @access('Admin','NGOStaff')
    def aid_request_details(rid):
        records=query('SELECT r.request_id,r.request_no,r.request_date,r.required_by,r.priority,r.status,r.duplicate_of,r.remarks,r.rejection_reason,r.review_date,f.head_name,f.cnic,f.family_size,f.verification_status,c.camp_name FROM dbo.Aid_Requests r JOIN dbo.Families f ON f.family_id=r.family_id JOIN dbo.Relief_Camps c ON c.camp_id=r.camp_id WHERE r.request_id=?',(rid,))
        if not records:raise ValueError('Aid request was not found.')
        items=query('SELECT i.item_name,i.unit,ri.quantity_requested,ri.quantity_approved,ri.status FROM dbo.Request_Items ri JOIN dbo.Items i ON i.item_id=ri.item_id WHERE ri.request_id=? ORDER BY ri.request_item_id',(rid,))
        return jsonify(request=records[0],items=items)
    @app.get('/api/records/<table>')
    @access('Admin','NGOStaff')
    def records(table):
        if table not in SCHEMA:raise ValueError('Unknown table.')
        if table=='Users' and session['role']!='Admin':return jsonify(error='Admin access required.'),403
        m=SCHEMA[table];cols=[m['pk']]+[f['name'] for f in m['fields'] if f['name']!='password_hash']
        q=request.args.get('q','').strip();where=[];p=[]
        if q:
            where.append('('+' OR '.join(f'CAST([{col}] AS NVARCHAR(500)) LIKE ?' for col in cols)+')');p.extend(['%'+q+'%']*len(cols))
        status=request.args.get('status','');statuscol=next((f['name'] for f in m['fields'] if f['name'] in ['status','verification_status','stock_status','delivery_status']),None)
        if status and statuscol:where.append(f'[{statuscol}]=?');p.append(status)
        wh=' WHERE '+' AND '.join(where) if where else ''
        page=max(1,int(request.args.get('page',1)));total=query(f'SELECT COUNT(*) total FROM dbo.[{table}]'+wh,p)[0]['total']
        order='ASC' if table=='Aid_Requests' else 'DESC'
        data=query('SELECT '+','.join('['+c+']' for c in cols)+f' FROM dbo.[{table}]'+wh+f' ORDER BY [{m["pk"]}] {order} OFFSET ? ROWS FETCH NEXT 20 ROWS ONLY',p+[(page-1)*20])
        if table=='Aid_Requests' and data:
            ids=[r['request_id'] for r in data];marks=','.join('?' for _ in ids)
            names=query(f'SELECT r.request_id,f.head_name family_name FROM dbo.Aid_Requests r JOIN dbo.Families f ON f.family_id=r.family_id WHERE r.request_id IN ({marks})',ids)
            by_id={r['request_id']:r['family_name'] for r in names}
            for row in data:row['family_name']=by_id.get(row['request_id'],'')
            cols.append('family_name')
        return jsonify(rows=data,total=total,page=page,columns=cols)
    @app.get('/api/options/<table>')
    @access('Admin','NGOStaff')
    def options(table):
        if table not in SCHEMA:raise ValueError('Unknown table.')
        details={
            'Donation_Items':"SELECT TOP 1000 di.donation_item_id id,CONCAT(d.receipt_no,' - ',i.item_name,' - accepted ',di.quantity_accepted,' - ',d.status) label FROM dbo.Donation_Items di JOIN dbo.Donations d ON d.donation_id=di.donation_id JOIN dbo.Items i ON i.item_id=di.item_id ORDER BY di.donation_item_id DESC",
            'Request_Items':"SELECT TOP 1000 ri.request_item_id id,CONCAT(r.request_no,' - ',i.item_name,' - camp ',r.camp_id,' - approved ',ri.quantity_approved) label FROM dbo.Request_Items ri JOIN dbo.Aid_Requests r ON r.request_id=ri.request_id JOIN dbo.Items i ON i.item_id=ri.item_id ORDER BY ri.request_item_id DESC",
            'Inventory':"SELECT TOP 1000 inventory_id id,CONCAT(item_name,' - ',camp_name,' - available ',quantity_available,' ',unit) label FROM dbo.vw_Stock ORDER BY inventory_id DESC",
            'Allocations':"SELECT TOP 1000 a.allocation_id id,CONCAT(a.allocation_no,' - ',i.item_name,' - ',a.quantity_allocated,' - ',a.status) label FROM dbo.Allocations a JOIN dbo.Request_Items ri ON ri.request_item_id=a.request_item_id JOIN dbo.Items i ON i.item_id=ri.item_id ORDER BY a.allocation_id DESC"}
        if table in details:return jsonify(query(details[table]))
        pk=SCHEMA[table]['pk'];label=next((f['name'] for f in SCHEMA[table]['fields'] if f['name'] in ['name','full_name','head_name','camp_name','area_name','item_name','request_no','receipt_no','allocation_no','tracking_no']),pk)
        return jsonify(query(f'SELECT TOP 1000 [{pk}] id,CAST([{label}] AS NVARCHAR(120)) label FROM dbo.[{table}] ORDER BY [{pk}] DESC'))
    protected=['Inventory','Allocations','Distributions','Request_Items']
    @app.route('/api/records/<table>',methods=['POST','PUT','DELETE'])
    @access('Admin','NGOStaff')
    def save(table):
        if table not in SCHEMA:raise ValueError('Unknown table.')
        if table=='Request_Items':raise ValueError('Change request quantities only in Aid request review. Quantities there are limited to whole numbers up to 12 and cannot exceed the request.')
        if table in protected:raise ValueError('Use the dedicated stock, allocation or delivery workflow.')
        if session['role']!='Admin' and table in ['Users','NGOs']+list(t for t in SCHEMA if t.endswith('_Users')):return jsonify(error='Admin access required.'),403
        d=request.get_json();m=SCHEMA[table];pk=m['pk'];rid=d.pop(pk,None)
        # Frozen source rows keep the already-reserved ledger consistent.
        if rid and table in ['Request_Items','Donation_Items','Aid_Requests','Donations','Families','Items','Relief_Camps']:
            guards={'Request_Items':'SELECT 1 FROM dbo.Allocations WHERE request_item_id=?','Donation_Items':'SELECT 1 FROM dbo.Inventory WHERE donation_item_id=?','Aid_Requests':'SELECT 1 FROM dbo.Allocations a JOIN dbo.Request_Items ri ON ri.request_item_id=a.request_item_id WHERE ri.request_id=?','Donations':'SELECT 1 FROM dbo.Inventory v JOIN dbo.Donation_Items di ON di.donation_item_id=v.donation_item_id WHERE di.donation_id=?','Families':'SELECT 1 FROM dbo.Aid_Requests WHERE family_id=?','Items':'SELECT 1 FROM dbo.Donation_Items WHERE item_id=?','Relief_Camps':'SELECT 1 FROM dbo.Inventory WHERE camp_id=?'}
            if query(guards[table],(rid,)):raise ValueError('This source record is in use and is locked to preserve the stock and delivery ledger.')
        if request.method=='DELETE':
            if session['role']!='Admin':return jsonify(error='Admin access required.'),403
            if table=='Users' and int(rid)==session['uid']:raise ValueError('You cannot delete your own account.')
            mutate(f'DELETE FROM dbo.[{table}] WHERE [{pk}]=?',(rid,));return jsonify(ok=True)
        if table=='Users':
            if d.get('password'):
                if len(d['password'])<8:raise ValueError('Use a password with at least 8 characters.')
                d['password_hash']=generate_password_hash(d.pop('password'))
            else:d.pop('password',None)
            if rid and int(rid)==session['uid'] and (d.get('role')!='Admin' or not d.get('is_active')):raise ValueError('Keep your own administrator account active.')
        allowed={f['name']:f for f in m['fields']};data={}
        for k,v in d.items():
            if k not in allowed:continue
            f=allowed[k]
            if v=='' or v is None:
                if f['required']:raise ValueError(k+' is required.')
                data[k]=None;continue
            if 'email' in k.lower() and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',str(v).strip()):raise ValueError('Enter a valid email address.')
            if f['type']=='BIT':v=int(v)
            elif f['type']=='INT':v=int(v)
            elif f['type'].startswith('DECIMAL'):v=Decimal(str(v))
            elif f['type'] in ['DATE','DATETIME2']:v=datetime.fromisoformat(str(v)) if f['type']=='DATETIME2' else date.fromisoformat(v)
            data[k]=v
        if not rid:
            for k,f in allowed.items():
                if k not in data and f['required']:
                    if f['type']=='DATETIME2':data[k]=datetime.now()
                    else:raise ValueError(k+' is required.')
        # Flag a possible duplicate without rejecting it.
        if table=='Aid_Requests' and not rid and not data.get('duplicate_of'):
            dup=query("SELECT TOP 1 request_id FROM dbo.Aid_Requests WHERE family_id=? AND status IN ('Pending','Approved') ORDER BY request_id DESC",(data.get('family_id'),))
            if dup:data['duplicate_of']=dup[0]['request_id']
        if table=='Family_Users' and data.get('role')=='Household':
            linked=query('SELECT role,cnic FROM dbo.Users WHERE user_id=?',(data.get('user_id'),))
            family=query('SELECT cnic FROM dbo.Families WHERE family_id=?',(data.get('family_id'),))
            if not linked or not family or linked[0]['role']!='Family' or linked[0]['cnic']!=family[0]['cnic']:raise ValueError('Household account must be a Family user with the same verified CNIC. Confirm identity before linking.')
        if not data:raise ValueError('No values supplied.')
        if rid:result=mutate(f'UPDATE dbo.[{table}] SET '+','.join(f'[{k}]=?' for k in data)+f' WHERE [{pk}]=?; SELECT ? AS id',list(data.values())+[rid,rid])
        else:result=mutate(f'INSERT dbo.[{table}] ('+','.join('['+k+']' for k in data)+') VALUES ('+','.join('?' for _ in data)+'); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id',list(data.values()))
        return jsonify(ok=True,result=result)
    @app.post('/api/workflow/<action>')
    @access('Admin','NGOStaff')
    def workflow(action):
        d=request.get_json();uid=session['uid']
        if action=='receive':s='EXEC dbo.usp_ReceiveDonation ?,?,?,?';p=[d['donation_item_id'],d['camp_id'],uid,d['quantity']]
        elif action=='allocate':s='EXEC dbo.usp_AllocateAid ?,?,?,?';p=[d['request_item_id'],d['inventory_id'],d['quantity'],uid]
        elif action=='deliver':s='EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?';p=[d['allocation_id'],d['quantity'],d['receiver_name'],d['receiver_cnic'],d['receiver_relation'],d['proof_type'],uid]
        elif action=='cancel':s='EXEC dbo.usp_CancelAllocation ?,?';p=[d['allocation_id'],d['reason']]
        else:raise ValueError('Unknown workflow.')
        return jsonify(ok=True,result=mutate(s,p))
    @app.get('/api/reports')
    @access('Admin','NGOStaff','Volunteer')
    def reports():
        start=date.fromisoformat(request.args['from']);end=date.fromisoformat(request.args['to']);period=request.args.get('period','day')
        if start>end:raise ValueError('From date must be on or before To date.')
        return jsonify(query('EXEC dbo.usp_ReliefReport ?,?,?',(start,end,period)))
    @app.get('/api/my-donations')
    @access()
    def my_donations():return jsonify(query("SELECT d.donation_id,d.receipt_no,d.donation_date,d.status,di.quantity_offered,di.quantity_accepted,i.item_name FROM dbo.Donations d JOIN dbo.Donation_Users du ON du.donation_id=d.donation_id AND du.role='Donor' LEFT JOIN dbo.Donation_Items di ON di.donation_id=d.donation_id LEFT JOIN dbo.Items i ON i.item_id=di.item_id WHERE du.user_id=? ORDER BY d.donation_id DESC",(session['uid'],)))
    @app.post('/api/donate')
    @access()
    def donate():
        d=request.get_json();qty=Decimal(str(d['quantity']))
        if qty<=0:raise ValueError('Quantity must be positive.')
        c=connect()
        try:
            cur=c.cursor();uid=session['uid'];u=query('SELECT full_name,phone,email FROM dbo.Users WHERE user_id=?',(uid,))[0]
            cur.execute("INSERT dbo.Donations(receipt_no,ngo_id,donor_name,donor_type,donor_phone,donor_email,donation_date,status) VALUES(?, ?,?,'Individual',?,?,CAST(GETDATE() AS DATE),'Offered'); SELECT CAST(SCOPE_IDENTITY() AS INT)",('DN-'+secrets.token_hex(12),d['ngo_id'],u['full_name'],u['phone'],u['email']))
            while not cur.description:cur.nextset()
            did=cur.fetchone()[0]
            cur.execute("INSERT dbo.Donation_Items(donation_id,item_id,quantity_offered,quantity_accepted,item_condition) VALUES(?,?,?,0,'New')",(did,d['item_id'],qty))
            cur.execute("INSERT dbo.Donation_Users(donation_id,user_id,role) VALUES(?,?,'Donor')",(did,uid));c.commit()
            return jsonify(ok=True,donation_id=did)
        except:c.rollback();raise
        finally:c.close()
    @app.get('/api/catalog')
    @access()
    def catalog():return jsonify(ngos=query("SELECT ngo_id id,name label FROM dbo.NGOs WHERE is_verified=1 AND status='Active'"),items=query('SELECT item_id id,item_name label,unit FROM dbo.Items ORDER BY item_name'))
    @app.get('/docs/<path:filename>')
    @access()
    def docs(filename):return send_from_directory(ROOT/'docs',filename)
    from .portals import register_portals
    register_portals(app,access)
    return app
