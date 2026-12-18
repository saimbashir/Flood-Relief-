"""Add explicit fictional family accounts and one volunteer assignment; never resets passwords."""
from app import connect
from werkzeug.security import generate_password_hash
def seed_portals():
    c=connect()
    try:
        cur=c.cursor()
        for username,offset in [('family',0),('family2',1)]:
            if cur.execute('SELECT 1 FROM dbo.Users WHERE username=?',username).fetchone():continue
            f=cur.execute('SELECT family_id,head_name,cnic,phone FROM dbo.Families ORDER BY family_id OFFSET ? ROWS FETCH NEXT 1 ROWS ONLY',offset).fetchone()
            if not f:continue
            # Only the explicitly fictional seeded identities are eligible.
            if not str(f.cnic).startswith('9800000'):continue
            cur.execute("INSERT dbo.Users(full_name,username,email,password_hash,cnic,phone,role,is_active,created_at) VALUES(?,?,?,?,?,?,'Family',1,SYSDATETIME()); SELECT CAST(SCOPE_IDENTITY() AS INT)",f.head_name,username,username+'@example.test',generate_password_hash('Flood@360Demo'),f.cnic,f.phone)
            while not cur.description:cur.nextset()
            uid=cur.fetchone()[0]
            cur.execute("INSERT dbo.Family_Users(family_id,user_id,role) VALUES(?,?,'Household')",f.family_id,uid)
        volunteer=cur.execute("SELECT user_id FROM dbo.Users WHERE username='volunteer' AND role='Volunteer'").fetchone()
        allocation=cur.execute("SELECT TOP 1 a.allocation_id FROM dbo.Allocations a WHERE a.status='Approved' AND a.allocation_no LIKE 'AL-DEMO-%' AND NOT EXISTS(SELECT 1 FROM dbo.Allocation_Users au WHERE au.allocation_id=a.allocation_id AND role='FieldVolunteer') ORDER BY a.allocation_id").fetchone()
        if volunteer and allocation:cur.execute("INSERT dbo.Allocation_Users(allocation_id,user_id,role) VALUES(?,?,'FieldVolunteer')",allocation[0],volunteer[0])
        c.commit();print('Family portals ready: family / Flood@360Demo; existing accounts preserved.')
    except:c.rollback();raise
    finally:c.close()
if __name__=='__main__':seed_portals()
