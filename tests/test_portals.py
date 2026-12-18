import sys,secrets,unittest
from datetime import date,timedelta
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app import create_app,query,connect

class PortalTests(unittest.TestCase):
    def setUp(self):
        self.client=create_app({'TESTING':True}).test_client();self.client.get('/')
        with self.client.session_transaction() as s:self.csrf=s['csrf']
        self.headers={'X-CSRF-Token':self.csrf};self.created_users=[];self.created_requests=[];self.created_donations=[]
    def post(self,path,data):return self.client.post('/api/'+path,json=data,headers=self.headers)
    def login(self,user):
        self.assertEqual(self.post('login',{'username':user,'password':'Flood@360Demo'}).status_code,200)
    def tearDown(self):
        c=connect()
        try:
            for rid in self.created_requests:
                c.execute('DELETE FROM dbo.Request_Users WHERE request_id=?',rid);c.execute('DELETE FROM dbo.Request_Items WHERE request_id=?',rid);c.execute('UPDATE dbo.Aid_Requests SET duplicate_of=NULL WHERE duplicate_of=?',rid);c.execute('DELETE FROM dbo.Aid_Requests WHERE request_id=?',rid)
            for did in self.created_donations:
                c.execute('DELETE FROM dbo.Donation_Users WHERE donation_id=?',did);c.execute('DELETE FROM dbo.Donation_Items WHERE donation_id=?',did);c.execute('DELETE FROM dbo.Donations WHERE donation_id=?',did)
            for uid in self.created_users:
                fs=[r[0] for r in c.execute("SELECT family_id FROM dbo.Family_Users WHERE user_id=? AND role='Household'",uid)]
                for fid in fs:
                    c.execute('DELETE FROM dbo.Family_Users WHERE family_id=?',fid);c.execute('DELETE FROM dbo.Families WHERE family_id=?',fid)
                c.execute('DELETE FROM dbo.Users WHERE user_id=?',uid)
            c.commit()
        finally:c.close()
    def registration(self,role='Family'):
        suffix=secrets.token_hex(5)
        return dict(role=role,full_name='Portal Test Family',username='test_'+suffix,email='test_'+suffix+'@example.test',cnic='97'+str(secrets.randbelow(10**11)).zfill(11),phone='03000000000',password='Test@360New',area_id=1,camp_id=1,family_size=4,children_count=1,elderly_count=1,head_gender='Female',address='Fictional test address',housing_status='Displaced')
    def signup(self,role='Family'):
        d=self.registration(role);r=self.post('register',d);self.assertEqual(r.status_code,201,r.json);self.created_users.append(r.json['user']['id']);return d,r.json['user']['id']
    def request(self,**changes):
        data=dict(camp_id=1,priority='High',required_by=(date.today()+timedelta(days=2)).isoformat(),remarks='Portal integration test',items=[dict(item_id=1,quantity=2)]);data.update(changes)
        r=self.post('family/request',data)
        if r.status_code==201:self.created_requests.append(query('SELECT request_id FROM dbo.Aid_Requests WHERE request_no=?',(r.json['request_no'],))[0]['request_id'])
        return r
    def test_family_registration_creates_private_pending_household(self):
        d,uid=self.signup();home=self.client.get('/api/family/home').json
        self.assertEqual(home['family']['verification_status'],'Pending');self.assertEqual(home['family']['cnic'],d['cnic']);self.assertEqual(home['requests'],[])
        self.assertEqual(self.client.get('/api/records/Families').status_code,403)
    def test_public_registration_cannot_grant_privileged_role(self):
        for role in ['Admin','NGOStaff','Volunteer']:
            self.assertEqual(self.post('register',self.registration(role)).status_code,400)
    def test_existing_household_cannot_be_claimed(self):
        d=self.registration();d['cnic']=query("SELECT TOP 1 cnic FROM dbo.Families")[0]['cnic'];self.assertEqual(self.post('register',d).status_code,400)
    def test_family_accounts_do_not_see_each_others_records(self):
        self.login('family');one=self.client.get('/api/family/home').json;self.login('family2');two=self.client.get('/api/family/home').json
        self.assertNotEqual(one['family']['family_id'],two['family']['family_id'])
        self.assertTrue(set(r['request_id'] for r in one['requests']).isdisjoint(r['request_id'] for r in two['requests']))
        self.assertTrue(set(r['distribution_id'] for r in one['deliveries']).isdisjoint(r['distribution_id'] for r in two['deliveries']))
    def test_family_request_submit_withdraw_and_attribution(self):
        self.login('family');r=self.request();self.assertEqual(r.status_code,201,r.json);rid=self.created_requests[-1]
        self.assertEqual(query('SELECT status FROM dbo.Aid_Requests WHERE request_id=?',(rid,))[0]['status'],'Pending')
        self.assertEqual(len(query("SELECT * FROM dbo.Request_Users WHERE request_id=? AND role='Submitter'",(rid,))),1)
        self.assertEqual(self.post(f'family/request/{rid}/withdraw',{}).status_code,200)
        self.assertEqual(query('SELECT status FROM dbo.Aid_Requests WHERE request_id=?',(rid,))[0]['status'],'Withdrawn')
    def test_family_cannot_withdraw_another_households_request(self):
        self.login('family');self.assertEqual(self.request().status_code,201);rid=self.created_requests[-1];self.login('family2');self.assertEqual(self.post(f'family/request/{rid}/withdraw',{}).status_code,403)
    def test_invalid_item_request_is_atomic(self):
        self.login('family');before=query('SELECT COUNT(*) n FROM dbo.Aid_Requests')[0]['n']
        self.assertEqual(self.request(items=[{'item_id':999999,'quantity':1}]).status_code,400)
        self.assertEqual(query('SELECT COUNT(*) n FROM dbo.Aid_Requests')[0]['n'],before)
    def test_family_request_rejects_wrong_camp_and_excess_quantity(self):
        self.login('family');self.assertEqual(self.request(camp_id=2).status_code,400)
        self.assertEqual(self.request(items=[{'item_id':1,'quantity':99}]).status_code,400)
        self.assertEqual(self.request(items=[{'item_id':1,'quantity':1},{'item_id':1,'quantity':1}]).status_code,400)
        self.assertEqual(self.request(required_by=(date.today()-timedelta(days=1)).isoformat()).status_code,400)
    def test_household_verification_then_request_approval(self):
        self.signup();home=self.client.get('/api/family/home').json;fid=home['family']['family_id'];self.assertEqual(self.request().status_code,201);rid=self.created_requests[-1]
        self.login('staff')
        self.assertEqual(self.post(f'staff/review/request/{rid}',{'decision':'Approved'}).status_code,400)
        self.assertEqual(self.post(f'staff/review/family/{fid}',{'decision':'Approved','reason':'Test identity verified'}).status_code,200)
        self.assertEqual(self.post(f'staff/review/request/{rid}',{'decision':'Approved'}).status_code,200)
        self.assertEqual(query('SELECT status FROM dbo.Aid_Requests WHERE request_id=?',(rid,))[0]['status'],'Approved')
    def test_donor_portal_trace_and_verification(self):
        self.signup('Donor');offer=self.post('donate',{'ngo_id':1,'item_id':1,'quantity':3});self.assertEqual(offer.status_code,200);did=offer.json['donation_id'];self.created_donations.append(did)
        self.assertEqual(self.client.get('/api/donor/impact').json['summary']['offers'],1)
        self.assertEqual(self.client.get('/api/family/home').status_code,403)
        self.login('staff');self.assertEqual(self.post(f'staff/review/donation/{did}',{'decision':'Approved','reason':'Inspected fictional supply'}).status_code,200)
        self.assertEqual(query('SELECT status FROM dbo.Donations WHERE donation_id=?',(did,))[0]['status'],'Verified')
        self.assertEqual(query('SELECT quantity_accepted FROM dbo.Donation_Items WHERE donation_id=?',(did,))[0]['quantity_accepted'],3)
    def test_volunteer_cannot_deliver_unassigned_allocation(self):
        self.login('volunteer');self.assertEqual(self.post('volunteer/deliver',{'allocation_id':999999}).status_code,403)
        self.assertEqual(self.client.get('/api/schema').status_code,403)
        self.assertEqual(self.client.get('/api/staff/home').status_code,403)
    def test_volunteer_can_record_assigned_partial_delivery_transactionally(self):
        self.login('volunteer');tasks=self.client.get('/api/volunteer/tasks').json['tasks'];task=next((t for t in tasks if t['status']=='Approved'),None);self.assertIsNotNone(task)
        c=connect()
        class Borrowed:
            def __getattr__(self,k):return getattr(c,k)
            def commit(self):pass
            def close(self):pass
        try:
            with patch('app.portals.connect',return_value=Borrowed()):
                r=self.post('volunteer/deliver',{'allocation_id':task['allocation_id'],'quantity':.25,'receiver_name':'Fictional Test','receiver_cnic':'9999999999999','receiver_relation':'Head','proof_type':'Signed receipt'})
                self.assertEqual(r.status_code,200,r.json)
                self.assertEqual(c.execute('SELECT COUNT(*) FROM dbo.Distributions WHERE allocation_id=? AND receiver_name=?',task['allocation_id'],'Fictional Test').fetchone()[0],1)
        finally:c.rollback();c.close()
    def test_own_profile_update_cannot_change_role(self):
        self.signup();r=self.client.put('/api/profile',json={'phone':'03001112222','role':'Admin'},headers=self.headers);self.assertEqual(r.status_code,200);self.assertEqual(self.client.get('/api/profile').json['role'],'Family')
    def test_password_change_requires_current_password(self):
        d,uid=self.signup('Donor');self.assertEqual(self.post('password',{'current_password':'wrong','new_password':'NewTest@360'}).status_code,400)
        self.assertEqual(self.post('password',{'current_password':d['password'],'new_password':'NewTest@360'}).status_code,200)
        self.post('logout',{});self.assertEqual(self.post('login',{'username':d['username'],'password':'NewTest@360'}).status_code,200)
    def test_csrf_required_for_registration_and_family_request(self):
        self.assertEqual(self.client.post('/api/register',json=self.registration()).status_code,403)
        self.login('family');self.assertEqual(self.client.post('/api/family/request',json={}).status_code,403)

if __name__=='__main__':unittest.main(verbosity=2)
