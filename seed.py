from pathlib import Path
import secrets
from datetime import date,datetime,timedelta
from werkzeug.security import generate_password_hash
from app import connect
ROOT=Path(__file__).resolve().parent
def seed():
    c=connect();cur=c.cursor()
    if cur.execute('SELECT COUNT(*) FROM dbo.Users').fetchone()[0]:
        print('Existing data preserved; seed skipped.');c.close();return
    if cur.execute("SELECT SUM(p.rows) FROM sys.partitions p JOIN sys.tables t ON t.object_id=p.object_id WHERE p.index_id IN (0,1)").fetchone()[0]:
        c.close();raise RuntimeError('Seed requires all project tables to be empty.')
    statements=[]
    def lit(v):
        if v is None:return 'NULL'
        if isinstance(v,(int,float)):return str(v)
        if isinstance(v,(date,datetime)):v=v.isoformat()
        return "N'"+str(v).replace("'","''")+"'"
    def insert(t,**d):
        s=f'INSERT dbo.[{t}] ('+','.join('['+k+']' for k in d)+') VALUES ('+','.join(lit(v) for v in d.values())+');'
        cur.execute(s);statements.append(s)
        return cur.execute('SELECT CAST(@@IDENTITY AS INT)').fetchone()[0]
    now=datetime.now();today=date.today()
    try:
        ngos=[]
        for i,name in enumerate(['Hope Pakistan Foundation','RiverCare Relief Network']):
            ngos.append(insert('NGOs',name=name,registration_no=f'DEMO-NGO-{i+1}',ngo_type='Nonprofit',contact_person=['Sara Ahmed','Ali Raza'][i],phone='03000000000',email=f'ngo{i+1}@example.test',address='Fictional relief office',city=['Lahore','Sukkur'][i],is_verified=1,status='Active',created_at=now))
        users=[]
        for i,(name,username,role) in enumerate([('Demo Administrator','admin','Admin'),('Sara Coordinator','staff','NGOStaff'),('Ahmed Volunteer','volunteer','Volunteer'),('Ayesha Donor','donor','Donor')]):
            users.append(insert('Users',ngo_id=ngos[0] if i<3 else None,full_name=name,username=username,email=username+'@example.test',password_hash=generate_password_hash('Flood@360Demo'),cnic=f'99000000000{i:02}',phone='03000000000',role=role,is_active=1,last_login=None,created_at=now))
        camps=[];areas=[]
        for i,(area,district,province) in enumerate([('Riverbank North','Dera Ghazi Khan','Punjab'),('Canal Settlement','Sukkur','Sindh')]):
            aid=insert('Affected_Areas',area_name=area,tehsil=district,district=district,province=province,flood_severity='High' if i==0 else 'Critical',flood_start_date=today-timedelta(days=50),accessibility_status='Limited',status='Active',created_at=now);areas.append(aid)
            camps.append(insert('Relief_Camps',camp_code=f'CAMP-{i+1:03}',area_id=aid,ngo_id=ngos[i],user_id=users[1],camp_name=['Hope Riverside Camp','RiverCare South Camp'][i],camp_type='Temporary',address='Fictional school relief ground',capacity=300,contact_phone='03000000000',status='Active',opened_on=today-timedelta(days=45),created_at=now))
        items=[]
        for i,(name,category,unit,limit) in enumerate([('Food ration pack','Food','pack',4),('Drinking water','Water','bottle',24),('Family tent','Shelter','tent',1),('Hygiene kit','Hygiene','kit',2)]):
            items.append(insert('Items',item_code=f'ITEM-{i+1:03}',item_name=name,category=category,unit=unit,is_perishable=int(i<2),reorder_level=20,max_per_family=limit,description='Fictional demonstration supply',created_at=now))
        stocks={}
        for ci,camp in enumerate(camps):
            for ii,item in enumerate(items):
                did=insert('Donations',receipt_no=f'RCPT-{ci+1}-{ii+1}',ngo_id=ngos[ci],donor_name='Ayesha Donor',donor_type='Individual',donor_phone='03000000000',donor_email='donor@example.test',donation_date=today-timedelta(days=40),received_at=now-timedelta(days=39),verified_at=now-timedelta(days=38),status='Verified',rejection_reason=None)
                for role,uid in [('Donor',users[3]),('Receiver',users[1]),('Verifier',users[0])]:insert('Donation_Users',donation_id=did,user_id=uid,role=role)
                di=insert('Donation_Items',donation_id=did,item_id=item,quantity_offered=120,quantity_accepted=100,item_condition='New',expiry_date=today+timedelta(days=180) if ii<2 else None,inspection_notes='Demo inspection passed')
                stocks[ci,ii]=insert('Inventory',donation_item_id=di,camp_id=camp,user_id=users[1],quantity_stocked=100,quantity_available=100,quantity_damaged=0,stock_status='Available',stocked_at=now-timedelta(days=37),last_updated=now)
        names=['Zain Abbas','Maryam Khan','Hassan Ali','Fatima Noor','Usman Raza','Amina Bibi','Bilal Shah','Sadia Malik','Omar Farooq','Nadia Iqbal','Hamza Ahmed','Sana Yousaf']
        for i,name in enumerate(names):
            ci=i%2
            fid=insert('Families',area_id=areas[ci],camp_id=camps[ci],cnic=f'98000000000{i:02}',head_name=name,head_gender='Female' if i%2 else 'Male',phone='03000000000',family_size=6,children_count=2,elderly_count=1,address=f'Fictional settlement {i+1}',housing_status='Displaced',verification_status='Verified',registered_at=now-timedelta(days=35-i))
            insert('Family_Users',family_id=fid,user_id=users[2],role='Registrar');insert('Family_Users',family_id=fid,user_id=users[1],role='Verifier')
            rid=insert('Aid_Requests',request_no=f'REQ-{i+1:04}',family_id=fid,camp_id=camps[ci],duplicate_of=None,request_date=today-timedelta(days=30-i*2),priority=['Urgent','High','Normal'][i%3],required_by=today+timedelta(days=7),status='Approved' if i<9 else 'Pending',review_date=now if i<9 else None,rejection_reason=None,remarks='Fictional household needs')
            insert('Request_Users',request_id=rid,user_id=users[2],role='Submitter')
            if i<9:insert('Request_Users',request_id=rid,user_id=users[1],role='Reviewer')
            ri=insert('Request_Items',request_id=rid,item_id=items[0],quantity_requested=4,quantity_approved=4 if i<9 else 0,justification='One week household ration',status='Approved' if i<9 else 'Pending')
            if i<7:
                al=insert('Allocations',allocation_no=f'AL-DEMO-{i+1:03}',request_item_id=ri,inventory_id=stocks[ci,0],quantity_allocated=4,allocated_at=now-timedelta(days=28-i*3),approved_at=now-timedelta(days=28-i*3),status='Approved',cancellation_reason=None)
                insert('Allocation_Users',allocation_id=al,user_id=users[1],role='Allocator');insert('Allocation_Users',allocation_id=al,user_id=users[0],role='Approver')
                if i<6:
                    dist=insert('Distributions',tracking_no=f'TR-DEMO-{i+1:03}',allocation_id=al,delivery_no=f'DEL-{i+1:03}',quantity_delivered=4,delivered_on=now-timedelta(days=26-i*4),receiver_name=name,receiver_cnic=f'98000000000{i:02}',receiver_relation='Head',proof_type='Signed receipt',delivery_status='Delivered')
                    insert('Distribution_Users',distribution_id=dist,user_id=users[2],role='Deliverer');insert('Distribution_Users',distribution_id=dist,user_id=users[1],role='Verifier')
        # Offered donation remains outside inventory until staff accepts and verifies it.
        did=insert('Donations',receipt_no='RCPT-OFFER-001',ngo_id=ngos[0],donor_name='Ayesha Donor',donor_type='Individual',donor_phone='03000000000',donor_email='donor@example.test',donation_date=today,received_at=None,verified_at=None,status='Offered',rejection_reason=None)
        insert('Donation_Items',donation_id=did,item_id=items[1],quantity_offered=60,quantity_accepted=0,item_condition='New',expiry_date=today+timedelta(days=180),inspection_notes=None)
        insert('Donation_Users',donation_id=did,user_id=users[3],role='Donor')
        c.commit()
        # Export executable seed for SSMS; guard every table, no destructive reset.
        guards=' OR '.join(f'EXISTS(SELECT 1 FROM dbo.[{n}])' for n in __import__('app').SCHEMA)
        (ROOT/'database/02_demo_data.sql').write_text("USE "+__import__("app").database_name()+";\nGO\nSET XACT_ABORT ON;\nIF "+guards+"\n THROW 51200,'Demo seed requires all project tables empty. Existing data preserved.',1;\nBEGIN TRAN;\n"+'\n'.join(statements)+'\nCOMMIT;\nGO\n',encoding='utf-8')
        print('Fictional demo seeded in all 18 entities. Login: admin / Flood@360Demo')
    except:c.rollback();raise
    finally:c.close()
if __name__=='__main__':seed()
