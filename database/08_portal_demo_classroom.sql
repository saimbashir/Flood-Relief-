-- Optional account examples. Run after 02_demo_data_classroom.sql.
USE FloodRelief360_Classroom;
GO
SET XACT_ABORT ON;
BEGIN TRAN;
IF NOT EXISTS(SELECT 1 FROM Users WHERE username=N'family')
BEGIN
 DECLARE @fid_0 INT,@name_0 NVARCHAR(120),@cnic_0 CHAR(13),@phone_0 NVARCHAR(24),@uid_0 INT;
 SELECT @fid_0=family_id,@name_0=head_name,@cnic_0=cnic,@phone_0=phone FROM Families ORDER BY family_id OFFSET 0 ROWS FETCH NEXT 1 ROWS ONLY;
 IF @cnic_0 LIKE '9800000%'
 BEGIN
 INSERT Users(full_name,username,email,password_hash,cnic,phone,role,is_active,created_at) VALUES(@name_0,N'family',N'family@example.test',N'scrypt:32768:8:1$Az9NWjzh8U02l9YE$3e3a465b5a36ab86aa6ccb247679d1adc08fd0b3664b1b0291fe7c9d09ad63fd5181e659253350810571d2d958a9705bf60c1f51824480c29223aa59cddf0c6f',@cnic_0,@phone_0,'Family',1,SYSDATETIME());
 SET @uid_0=SCOPE_IDENTITY();
 INSERT Family_Users(family_id,user_id,role) VALUES(@fid_0,@uid_0,'Household');
 END
END;
IF NOT EXISTS(SELECT 1 FROM Users WHERE username=N'family2')
BEGIN
 DECLARE @fid_1 INT,@name_1 NVARCHAR(120),@cnic_1 CHAR(13),@phone_1 NVARCHAR(24),@uid_1 INT;
 SELECT @fid_1=family_id,@name_1=head_name,@cnic_1=cnic,@phone_1=phone FROM Families ORDER BY family_id OFFSET 1 ROWS FETCH NEXT 1 ROWS ONLY;
 IF @cnic_1 LIKE '9800000%'
 BEGIN
 INSERT Users(full_name,username,email,password_hash,cnic,phone,role,is_active,created_at) VALUES(@name_1,N'family2',N'family2@example.test',N'scrypt:32768:8:1$Az9NWjzh8U02l9YE$3e3a465b5a36ab86aa6ccb247679d1adc08fd0b3664b1b0291fe7c9d09ad63fd5181e659253350810571d2d958a9705bf60c1f51824480c29223aa59cddf0c6f',@cnic_1,@phone_1,'Family',1,SYSDATETIME());
 SET @uid_1=SCOPE_IDENTITY();
 INSERT Family_Users(family_id,user_id,role) VALUES(@fid_1,@uid_1,'Household');
 END
END;
DECLARE @volunteer INT=(SELECT user_id FROM Users WHERE username='volunteer' AND role='Volunteer');
DECLARE @allocation INT=(SELECT TOP 1 a.allocation_id FROM Allocations a WHERE a.status='Approved' AND a.allocation_no LIKE 'AL-DEMO-%' AND NOT EXISTS(SELECT 1 FROM Allocation_Users au WHERE au.allocation_id=a.allocation_id AND au.role='FieldVolunteer') ORDER BY a.allocation_id);
IF @volunteer IS NOT NULL AND @allocation IS NOT NULL INSERT Allocation_Users(allocation_id,user_id,role) VALUES(@allocation,@volunteer,'FieldVolunteer');
COMMIT;
GO
