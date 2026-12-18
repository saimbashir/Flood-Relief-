-- Run after the classroom views and procedures have been created.
USE FloodRelief360_Classroom;
GO
-- 3: SELECT, WHERE, INNER/LEFT JOIN, ORDER BY, GROUP BY, HAVING, subquery.
SELECT r.request_no,f.head_name,r.priority,r.status,c.camp_name FROM Aid_Requests r
JOIN Families f ON f.family_id=r.family_id JOIN Relief_Camps c ON c.camp_id=r.camp_id
WHERE r.status='Pending' ORDER BY CASE r.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 ELSE 2 END,r.request_date;
SELECT n.name,COUNT(d.donation_id) AS donations FROM NGOs n
LEFT JOIN Donations d ON d.ngo_id=n.ngo_id GROUP BY n.name HAVING COUNT(d.donation_id)>0 ORDER BY donations DESC;
SELECT * FROM vw_Stock WHERE low_stock=1 ORDER BY camp_name,item_name;
-- Possible duplicates require human review; never auto reject a family.
SELECT family_id,COUNT(*) AS open_requests FROM Aid_Requests WHERE status IN ('Pending','Approved') GROUP BY family_id HAVING COUNT(*)>1;
SELECT f.head_name FROM Families f WHERE NOT EXISTS(SELECT 1 FROM Aid_Requests r WHERE r.family_id=f.family_id);
-- 4: views keep joins reusable; they do not create copies of data.
SELECT * FROM vw_RequestProgress ORDER BY request_date DESC;
-- 8: inclusive calendar date bounds; parameterized procedure supports all periods.
DECLARE @today DATE=CAST(GETDATE() AS DATE);
DECLARE @start DATE=DATEADD(day,-60,@today);
EXEC usp_ReliefReport @from_date=@start,@to_date=@today,@period='day';
EXEC usp_ReliefReport @from_date=@start,@to_date=@today,@period='week';
EXEC usp_ReliefReport @from_date=@start,@to_date=@today,@period='biweekly';
EXEC usp_ReliefReport @from_date=@start,@to_date=@today,@period='month';
GO
