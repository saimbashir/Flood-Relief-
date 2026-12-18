"""Role-specific workflows. Household identity comes from a reviewed ownership link."""
import secrets,re
from datetime import date
from decimal import Decimal,InvalidOperation
from flask import request,jsonify,session
from werkzeug.security import generate_password_hash,check_password_hash
from . import query,mutate,connect,rows

def text(d,k,limit=250,required=True):
    v=str(d.get(k,'')).strip()
    if required and not v:raise ValueError(k.replace('_',' ').title()+' is required.')
    if len(v)>limit:raise ValueError(k.replace('_',' ').title()+' is too long.')
    return v
def quantity(v):
    try:q=Decimal(str(v))
    except (InvalidOperation,ValueError):raise ValueError('Enter a valid quantity.')
    if not q.is_finite() or q<=0 or q>9999999999 or q.as_tuple().exponent < -2:raise ValueError('Use a positive quantity with at most two decimal places.')
    return q
def whole_quantity(v,allow_zero=False,maximum=9999999999):
    raw=str(v).strip()
    if not re.fullmatch(r'[0-9]+',raw):raise ValueError('Enter a whole-number quantity; decimals are not allowed.')
    q=int(raw)
    if q<(0 if allow_zero else 1) or q>maximum:raise ValueError(f'Quantity must be between {0 if allow_zero else 1} and {maximum}.')
    return q
def identity(cur):
    while not cur.description:cur.nextset()
    return cur.fetchone()[0]
def household():
    f=query("SELECT f.*,c.camp_name,a.area_name,a.district,a.province FROM dbo.Families f JOIN dbo.Family_Users fu ON fu.family_id=f.family_id AND fu.role='Household' JOIN dbo.Affected_Areas a ON a.area_id=f.area_id LEFT JOIN dbo.Relief_Camps c ON c.camp_id=f.camp_id WHERE fu.user_id=?",(session['uid'],))
    if not f:raise ValueError('Your household link is awaiting administrator verification. Contact the relief desk.')
    return f[0]

def register_portals(app,access):
    @app.errorhandler(KeyError)
    def missing(e):return jsonify(error='A required field is missing.'),400
    @app.get('/api/public')
    def public():
        return jsonify(counts=query("SELECT (SELECT COUNT(*) FROM dbo.Families) families,(SELECT COUNT(*) FROM dbo.Relief_Camps WHERE status='Active') camps,(SELECT COUNT(*) FROM dbo.NGOs WHERE is_verified=1) ngos,(SELECT COUNT(*) FROM dbo.Distributions) deliveries")[0],areas=query("SELECT area_id id,CONCAT(area_name,' · ',district) label FROM dbo.Affected_Areas WHERE status='Active'"),camps=query("SELECT c.camp_id,c.camp_name,c.area_id,c.address,c.contact_phone,c.capacity,a.district,a.province,n.name ngo_name FROM dbo.Relief_Camps c JOIN dbo.Affected_Areas a ON a.area_id=c.area_id JOIN dbo.NGOs n ON n.ngo_id=c.ngo_id WHERE c.status='Active'"))
    @app.post('/api/register')
    def register():
        d=request.get_json();role=d.get('role')
        if role not in ['Family','Donor']:raise ValueError('Public registration is available for families and donors.')
        name=text(d,'full_name',120);username=text(d,'username',60);email=text(d,'email',160);cnic=text(d,'cnic',13);phone=text(d,'phone',24)
        if not re.fullmatch(r'[A-Za-z0-9_.-]{3,60}',username):raise ValueError('Username must contain 3–60 letters, numbers, dots, hyphens or underscores.')
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):raise ValueError('Enter a valid email address.')
        if not re.fullmatch(r'\d{13}',cnic):raise ValueError('CNIC must have 13 digits without dashes.')
        password=text(d,'password',128)
        if len(password)<8:raise ValueError('Use at least 8 characters for your password.')
        c=connect()
        try:
            cur=c.cursor()
            if role=='Family' and cur.execute('SELECT 1 FROM dbo.Families WITH(UPDLOCK,HOLDLOCK) WHERE cnic=?',cnic).fetchone():raise ValueError('This household is already registered. Ask an administrator to verify your identity and link an account; existing records cannot be claimed online.')
            cur.execute("INSERT dbo.Users(full_name,username,email,password_hash,cnic,phone,role,is_active,created_at) VALUES(?,?,?,?,?,?,?,1,SYSDATETIME());SELECT CAST(SCOPE_IDENTITY() AS INT)",name,username,email,generate_password_hash(password),cnic,phone,role);uid=identity(cur)
            if role=='Family':
                area=int(d['area_id']);camp=int(d['camp_id']) if d.get('camp_id') else None;size=int(d['family_size']);children=int(d.get('children_count',0));elderly=int(d.get('elderly_count',0))
                if size<1 or size>100 or min(children,elderly)<0 or children+elderly>size:raise ValueError('Check household size, children and elderly counts.')
                if not cur.execute("SELECT 1 FROM dbo.Affected_Areas WHERE area_id=? AND status='Active'",area).fetchone():raise ValueError('Choose an active affected area.')
                if camp and not cur.execute("SELECT 1 FROM dbo.Relief_Camps WHERE camp_id=? AND area_id=? AND status='Active'",camp,area).fetchone():raise ValueError('The camp must serve your selected affected area.')
                cur.execute("INSERT dbo.Families(area_id,camp_id,cnic,head_name,head_gender,phone,family_size,children_count,elderly_count,address,housing_status,verification_status,registered_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'Pending',SYSDATETIME());SELECT CAST(SCOPE_IDENTITY() AS INT)",area,camp,cnic,name,text(d,'head_gender',20),phone,size,children,elderly,text(d,'address',250),text(d,'housing_status',40));fid=identity(cur)
                cur.execute("INSERT dbo.Family_Users(family_id,user_id,role) VALUES(?,?,'Household')",fid,uid)
                cur.execute("INSERT dbo.Family_Users(family_id,user_id,role) VALUES(?,?,'Registrar')",fid,uid)
            c.commit();session.update(uid=uid,name=name,role=role)
            return jsonify(ok=True,user={'id':uid,'name':name,'role':role}),201
        except:c.rollback();raise
        finally:c.close()
    @app.post('/api/staff/families')
    @access('Admin','NGOStaff')
    def register_family_by_staff():
        d=request.get_json() or {}
        name=text(d,'head_name',120);cnic=text(d,'cnic',13);phone=text(d,'phone',24)
        address=text(d,'address',250);gender=text(d,'head_gender',20)
        housing=text(d,'housing_status',40)
        if not re.fullmatch(r'\d{13}',cnic):raise ValueError('CNIC must have 13 digits without dashes.')
        if gender not in ('Male','Female','Other'):raise ValueError('Choose a valid gender.')
        if housing not in ('Displaced','Damaged home','Temporary shelter','Returned home'):raise ValueError('Choose a valid housing status.')
        try:
            area=int(d['area_id']);camp=int(d['camp_id']) if d.get('camp_id') else None
            size=int(d['family_size']);children=int(d.get('children_count',0));elderly=int(d.get('elderly_count',0))
        except (KeyError,TypeError,ValueError):raise ValueError('Enter a valid area, camp and household counts.')
        if size<1 or size>100 or min(children,elderly)<0 or children+elderly>size:raise ValueError('Check household size, children and elderly counts.')
        c=connect()
        try:
            cur=c.cursor()
            if cur.execute('SELECT 1 FROM dbo.Families WITH(UPDLOCK,HOLDLOCK) WHERE cnic=?',cnic).fetchone():raise ValueError('A household with this CNIC already exists. Review the existing record instead of registering it again.')
            if not cur.execute("SELECT 1 FROM dbo.Affected_Areas WHERE area_id=? AND status='Active'",area).fetchone():raise ValueError('Choose an active affected area.')
            if camp and not cur.execute("SELECT 1 FROM dbo.Relief_Camps WHERE camp_id=? AND area_id=? AND status='Active'",camp,area).fetchone():raise ValueError('The camp must serve the selected affected area.')
            cur.execute("INSERT dbo.Families(area_id,camp_id,cnic,head_name,head_gender,phone,family_size,children_count,elderly_count,address,housing_status,verification_status,verification_notes,registered_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'Pending',?,SYSDATETIME());SELECT CAST(SCOPE_IDENTITY() AS INT)",area,camp,cnic,name,gender,phone,size,children,elderly,address,housing,'Registered in person by NGO staff; awaiting identity verification.');fid=identity(cur)
            cur.execute("INSERT dbo.Family_Users(family_id,user_id,role) VALUES(?,?,'Registrar')",fid,session['uid'])
            c.commit();return jsonify(ok=True,family_id=fid),201
        except:c.rollback();raise
        finally:c.close()
    @app.route('/api/profile',methods=['GET','PUT'])
    @access()
    def profile():
        if request.method=='GET':return jsonify(query('SELECT full_name,username,email,phone,role,last_login FROM dbo.Users WHERE user_id=?',(session['uid'],))[0])
        d=request.get_json();phone=text(d,'phone',24)
        mutate('UPDATE dbo.Users SET phone=? WHERE user_id=?',(phone,session['uid']))
        return jsonify(ok=True)
    @app.post('/api/password')
    @access()
    def password():
        d=request.get_json();new=text(d,'new_password',128)
        if len(new)<8:raise ValueError('Use at least 8 characters for the new password.')
        old=query('SELECT password_hash FROM dbo.Users WHERE user_id=?',(session['uid'],))[0]['password_hash']
        if not check_password_hash(old,d.get('current_password','')):raise ValueError('Your current password is incorrect.')
        mutate('UPDATE dbo.Users SET password_hash=? WHERE user_id=?',(generate_password_hash(new),session['uid']));return jsonify(ok=True)
    @app.get('/api/family/home')
    @access('Family')
    def family_home():
        f=household();fid=f['family_id']
        return jsonify(family=f,requests=query('SELECT v.*,r.required_by,r.remarks,r.rejection_reason,r.duplicate_of,r.review_date FROM dbo.vw_RequestProgress v JOIN dbo.Aid_Requests r ON r.request_id=v.request_id WHERE r.family_id=? ORDER BY v.request_date ASC,v.request_id ASC',(fid,)),deliveries=query('SELECT h.* FROM dbo.vw_DistributionHistory h JOIN dbo.Aid_Requests r ON r.request_no=h.request_no WHERE r.family_id=? ORDER BY delivered_on DESC',(fid,)),camps=query("SELECT camp_id id,camp_name label,address,contact_phone FROM dbo.Relief_Camps WHERE area_id=? AND status='Active'",(f['area_id'],)),items=query('SELECT item_id id,item_name label,unit FROM dbo.Items ORDER BY item_name'))
    @app.put('/api/family/profile')
    @access('Family')
    def family_profile():
        f=household();d=request.get_json();phone=text(d,'phone',24);address=text(d,'address',250)
        c=connect()
        try:
            c.execute('UPDATE dbo.Families SET phone=?,address=? WHERE family_id=?',phone,address,f['family_id']);c.execute('UPDATE dbo.Users SET phone=? WHERE user_id=?',phone,session['uid']);c.commit();return jsonify(ok=True)
        except:c.rollback();raise
        finally:c.close()
    @app.post('/api/family/request')
    @access('Family')
    def family_request():
        f=household();d=request.get_json();camp=int(d['camp_id']);priority=d.get('priority','Normal');required=date.fromisoformat(d['required_by']);today=date.today();lines=d.get('items',[])
        if priority not in ['Low','Normal','High','Urgent']:raise ValueError('Choose a valid priority.')
        if required<today:raise ValueError('Required-by date cannot be in the past.')
        if not isinstance(lines,list) or not 1<=len(lines)<=20:raise ValueError('Add between 1 and 20 different supplies.')
        if len({int(l['item_id']) for l in lines})!=len(lines):raise ValueError('Add each supply only once.')
        c=connect()
        try:
            cur=c.cursor()
            if not cur.execute("SELECT 1 FROM dbo.Relief_Camps WHERE camp_id=? AND area_id=? AND status='Active'",camp,f['area_id']).fetchone():raise ValueError('Choose an active camp serving your area.')
            # Serializes concurrent family submissions and duplicate checks.
            cur.execute('SELECT family_id FROM dbo.Families WITH(UPDLOCK,HOLDLOCK) WHERE family_id=?',f['family_id']).fetchone()
            dup=cur.execute("SELECT TOP 1 request_id FROM dbo.Aid_Requests WHERE family_id=? AND status IN ('Pending','Approved') ORDER BY request_id DESC",f['family_id']).fetchone()
            number='REQ-'+secrets.token_hex(8).upper()
            cur.execute("INSERT dbo.Aid_Requests(request_no,family_id,camp_id,duplicate_of,request_date,priority,required_by,status,remarks) VALUES(?,?,?,?,CAST(GETDATE() AS DATE),?,?,'Pending',?);SELECT CAST(SCOPE_IDENTITY() AS INT)",number,f['family_id'],camp,dup[0] if dup else None,priority,required,text(d,'remarks',500,False));rid=identity(cur)
            for l in lines:
                iid=int(l['item_id']);qty=whole_quantity(l['quantity'],maximum=12);item=cur.execute('SELECT 1 FROM dbo.Items WHERE item_id=?',iid).fetchone()
                if not item:raise ValueError('Choose an available supply item.')
                cur.execute("INSERT dbo.Request_Items(request_id,item_id,quantity_requested,quantity_approved,justification,status) VALUES(?,?,?,0,?,'Pending')",rid,iid,qty,text(d,'remarks',500,False))
            cur.execute("INSERT dbo.Request_Users(request_id,user_id,role) VALUES(?,?,'Submitter')",rid,session['uid']);c.commit()
            return jsonify(ok=True,request_no=number,duplicate_warning=bool(dup)),201
        except:c.rollback();raise
        finally:c.close()
    @app.post('/api/family/request/<int:rid>/withdraw')
    @access('Family')
    def withdraw(rid):
        f=household();result=mutate("UPDATE dbo.Aid_Requests SET status='Withdrawn',rejection_reason='Withdrawn by household' WHERE request_id=? AND family_id=? AND status='Pending';SELECT @@ROWCOUNT changed",(rid,f['family_id']))
        if not result[0]['changed']:return jsonify(error='Only your own pending request can be withdrawn.'),403
        return jsonify(ok=True)
    @app.get('/api/donor/impact')
    @access('Donor','Admin','NGOStaff','Volunteer')
    def donor_impact():
        return jsonify(summary=query("SELECT COUNT(DISTINCT d.donation_id) offers,COUNT(DISTINCT CASE WHEN d.status='Verified' THEN d.donation_id END) verified FROM dbo.Donations d JOIN dbo.Donation_Users u ON u.donation_id=d.donation_id WHERE u.user_id=? AND u.role='Donor'",(session['uid'],))[0],trace=query("SELECT d.receipt_no,i.item_name,i.unit,c.camp_name,SUM(x.quantity_delivered) delivered FROM dbo.Donations d JOIN dbo.Donation_Users u ON u.donation_id=d.donation_id AND u.role='Donor' JOIN dbo.Donation_Items di ON di.donation_id=d.donation_id JOIN dbo.Items i ON i.item_id=di.item_id JOIN dbo.Inventory v ON v.donation_item_id=di.donation_item_id JOIN dbo.Relief_Camps c ON c.camp_id=v.camp_id JOIN dbo.Allocations a ON a.inventory_id=v.inventory_id JOIN dbo.Distributions x ON x.allocation_id=a.allocation_id WHERE u.user_id=? GROUP BY d.receipt_no,i.item_name,i.unit,c.camp_name",(session['uid'],)))
    @app.get('/api/staff/home')
    @access('Admin','NGOStaff')
    def staff_home():
        return jsonify(families=query("SELECT TOP 20 family_id,head_name,cnic,family_size,verification_status FROM dbo.Families WHERE verification_status='Pending' ORDER BY registered_at,family_id"),requests=query("SELECT TOP 200 r.request_id,r.request_no,r.request_date,r.status,r.priority,r.duplicate_of,r.required_by,r.remarks,f.head_name,f.verification_status,c.camp_name,i.item_name,i.unit,ri.request_item_id,ri.quantity_requested,ri.quantity_approved,ri.status item_status FROM dbo.Aid_Requests r JOIN dbo.Families f ON f.family_id=r.family_id JOIN dbo.Relief_Camps c ON c.camp_id=r.camp_id JOIN dbo.Request_Items ri ON ri.request_id=r.request_id JOIN dbo.Items i ON i.item_id=ri.item_id ORDER BY r.request_date ASC,r.request_id ASC,ri.request_item_id ASC"),donations=query("SELECT TOP 30 d.donation_id,d.receipt_no,d.donor_name,d.status,i.item_name,di.donation_item_id,di.quantity_offered,di.expiry_date FROM dbo.Donations d JOIN dbo.Donation_Items di ON di.donation_id=d.donation_id JOIN dbo.Items i ON i.item_id=di.item_id WHERE d.status IN ('Offered','Received') ORDER BY d.donation_date"),volunteers=query("SELECT user_id id,full_name label FROM dbo.Users WHERE role='Volunteer' AND is_active=1"),allocations=query("SELECT a.allocation_id,a.allocation_no,a.quantity_allocated,i.item_name,f.head_name,c.camp_name,au.user_id volunteer_id FROM dbo.Allocations a JOIN dbo.Request_Items ri ON ri.request_item_id=a.request_item_id JOIN dbo.Items i ON i.item_id=ri.item_id JOIN dbo.Aid_Requests r ON r.request_id=ri.request_id JOIN dbo.Families f ON f.family_id=r.family_id JOIN dbo.Relief_Camps c ON c.camp_id=r.camp_id LEFT JOIN dbo.Allocation_Users au ON au.allocation_id=a.allocation_id AND au.role='FieldVolunteer' WHERE a.status='Approved'"))
    @app.post('/api/staff/review/<kind>/<int:rid>')
    @access('Admin','NGOStaff')
    def review(kind,rid):
        d=request.get_json();decision=d.get('decision');reason=text(d,'reason',500,False);c=connect()
        if decision not in ['Approved','Rejected']:raise ValueError('Choose approve or reject.')
        if decision=='Rejected' and not reason:raise ValueError('Add a reason so the applicant understands the decision.')
        try:
            cur=c.cursor();uid=session['uid']
            if kind=='family':
                f=cur.execute('SELECT verification_status FROM dbo.Families WITH(UPDLOCK,HOLDLOCK) WHERE family_id=?',rid).fetchone()
                if not f or f[0]!='Pending':raise ValueError('This household has already been reviewed or is missing.')
                cur.execute('UPDATE dbo.Families SET verification_status=?,verification_notes=? WHERE family_id=?','Verified' if decision=='Approved' else 'Rejected',reason or 'Household details verified by the relief team.',rid)
                cur.execute("UPDATE dbo.Family_Users SET user_id=? WHERE family_id=? AND role='Verifier';IF @@ROWCOUNT=0 INSERT dbo.Family_Users(family_id,user_id,role) VALUES(?,?,'Verifier')",uid,rid,rid,uid)
            elif kind=='request':
                r=cur.execute('SELECT r.status,f.verification_status FROM dbo.Aid_Requests r WITH(UPDLOCK,HOLDLOCK) JOIN dbo.Families f ON f.family_id=r.family_id WHERE request_id=?',rid).fetchone()
                if not r or r[0]!='Pending':raise ValueError('Only pending requests can be reviewed.')
                if decision=='Approved' and r[1]!='Verified':raise ValueError('Verify this household before approving its request.')
                supplied={int(x['request_item_id']):whole_quantity(x['quantity'],allow_zero=True) for x in d.get('items',[])}
                for line in cur.execute('SELECT request_item_id,quantity_requested FROM dbo.Request_Items WHERE request_id=?',rid).fetchall():
                    qty=supplied.get(line[0],min(12,int(line[1]))) if decision=='Approved' else 0
                    if qty>min(12,int(line[1])):raise ValueError('Approval cannot exceed 12 or the requested quantity.')
                    cur.execute('UPDATE dbo.Request_Items SET quantity_approved=?,status=? WHERE request_item_id=?',qty,decision,line[0])
                if decision=='Approved' and supplied and not any(qty>0 for qty in supplied.values()):raise ValueError('Approve at least one supply with a positive whole-number quantity.')
                cur.execute('UPDATE dbo.Aid_Requests SET status=?,review_date=SYSDATETIME(),rejection_reason=? WHERE request_id=?',decision,reason or None,rid)
                cur.execute("UPDATE dbo.Request_Users SET user_id=? WHERE request_id=? AND role='Reviewer';IF @@ROWCOUNT=0 INSERT dbo.Request_Users(request_id,user_id,role) VALUES(?,?,'Reviewer')",uid,rid,rid,uid)
            elif kind=='donation':
                r=cur.execute('SELECT status FROM dbo.Donations WITH(UPDLOCK,HOLDLOCK) WHERE donation_id=?',rid).fetchone()
                if not r or r[0] not in ['Offered','Received']:raise ValueError('Only offered or received donations can be reviewed.')
                supplied={int(x['donation_item_id']):quantity(x['quantity']) for x in d.get('items',[])}
                for line in cur.execute('SELECT donation_item_id,quantity_offered,expiry_date FROM dbo.Donation_Items WHERE donation_id=?',rid).fetchall():
                    qty=supplied.get(line[0],line[1]) if decision=='Approved' else 0
                    if qty>line[1]:raise ValueError('Accepted quantity cannot exceed the offered quantity.')
                    if decision=='Approved' and line[2] and line[2]<date.today():raise ValueError('Expired supplies cannot be verified.')
                    cur.execute('UPDATE dbo.Donation_Items SET quantity_accepted=?,inspection_notes=? WHERE donation_item_id=?',qty,reason or 'Inspected and verified by relief staff',line[0])
                cur.execute("UPDATE dbo.Donations SET status=?,received_at=CASE WHEN ?='Verified' THEN COALESCE(received_at,SYSDATETIME()) ELSE received_at END,verified_at=CASE WHEN ?='Verified' THEN SYSDATETIME() ELSE NULL END,rejection_reason=? WHERE donation_id=?",'Verified' if decision=='Approved' else 'Rejected','Verified' if decision=='Approved' else 'Rejected','Verified' if decision=='Approved' else 'Rejected',reason or None,rid)
                for role in ['Receiver','Verifier']:
                    cur.execute('UPDATE dbo.Donation_Users SET user_id=? WHERE donation_id=? AND role=?;IF @@ROWCOUNT=0 INSERT dbo.Donation_Users(donation_id,user_id,role) VALUES(?,?,?)',uid,rid,role,rid,uid,role)
            else:raise ValueError('Unknown review type.')
            c.commit();return jsonify(ok=True)
        except:c.rollback();raise
        finally:c.close()
    @app.post('/api/staff/assign')
    @access('Admin','NGOStaff')
    def assign():
        d=request.get_json();aid=int(d['allocation_id']);uid=int(d['volunteer_id']);c=connect()
        try:
            cur=c.cursor()
            if not cur.execute("SELECT 1 FROM dbo.Allocations WITH(UPDLOCK,HOLDLOCK) WHERE allocation_id=? AND status='Approved'",aid).fetchone():raise ValueError('Only approved, outstanding allocations can be assigned.')
            if not cur.execute("SELECT 1 FROM dbo.Users WHERE user_id=? AND role='Volunteer' AND is_active=1",uid).fetchone():raise ValueError('Choose an active volunteer.')
            cur.execute("UPDATE dbo.Allocation_Users SET user_id=? WHERE allocation_id=? AND role='FieldVolunteer';IF @@ROWCOUNT=0 INSERT dbo.Allocation_Users(allocation_id,user_id,role) VALUES(?,?,'FieldVolunteer')",uid,aid,aid,uid);c.commit();return jsonify(ok=True)
        except:c.rollback();raise
        finally:c.close()
    @app.get('/api/volunteer/tasks')
    @access('Volunteer')
    def tasks():
        return jsonify(tasks=query("SELECT a.allocation_id,a.allocation_no,a.status,a.quantity_allocated-COALESCE((SELECT SUM(quantity_delivered) FROM dbo.Distributions WHERE allocation_id=a.allocation_id),0) remaining,i.item_name,i.unit,f.head_name,f.phone,c.camp_name,c.address,c.contact_phone FROM dbo.Allocations a JOIN dbo.Allocation_Users au ON au.allocation_id=a.allocation_id AND au.role='FieldVolunteer' JOIN dbo.Request_Items ri ON ri.request_item_id=a.request_item_id JOIN dbo.Items i ON i.item_id=ri.item_id JOIN dbo.Aid_Requests r ON r.request_id=ri.request_id JOIN dbo.Families f ON f.family_id=r.family_id JOIN dbo.Relief_Camps c ON c.camp_id=r.camp_id WHERE au.user_id=? ORDER BY CASE WHEN a.status='Approved' THEN 0 ELSE 1 END,a.allocated_at DESC",(session['uid'],)),history=query("SELECT d.tracking_no,d.delivered_on,d.quantity_delivered,d.receiver_name,i.item_name,i.unit FROM dbo.Distributions d JOIN dbo.Distribution_Users du ON du.distribution_id=d.distribution_id AND du.role='Deliverer' JOIN dbo.Allocations a ON a.allocation_id=d.allocation_id JOIN dbo.Request_Items ri ON ri.request_item_id=a.request_item_id JOIN dbo.Items i ON i.item_id=ri.item_id WHERE du.user_id=? ORDER BY d.delivered_on DESC",(session['uid'],)))
    @app.post('/api/volunteer/deliver')
    @access('Volunteer')
    def volunteer_deliver():
        d=request.get_json();aid=int(d['allocation_id']);c=connect()
        try:
            cur=c.cursor()
            if not cur.execute("SELECT 1 FROM dbo.Allocations a WITH(UPDLOCK,HOLDLOCK) JOIN dbo.Allocation_Users au ON au.allocation_id=a.allocation_id AND au.role='FieldVolunteer' WHERE a.allocation_id=? AND au.user_id=? AND a.status='Approved'",aid,session['uid']).fetchone():return jsonify(error='This outstanding task is not assigned to you.'),403
            cnic=text(d,'receiver_cnic',13)
            if not re.fullmatch(r'\d{13}',cnic):raise ValueError('Receiver CNIC must have 13 digits.')
            cur.execute('EXEC dbo.usp_RecordDelivery ?,?,?,?,?,?,?',aid,quantity(d['quantity']),text(d,'receiver_name',120),cnic,text(d,'receiver_relation',40),text(d,'proof_type',40),session['uid']);result=rows(cur);c.commit();return jsonify(ok=True,result=result)
        except:c.rollback();raise
        finally:c.close()
