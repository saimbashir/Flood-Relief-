-- Run once after the classroom views and triggers.
USE FloodRelief360_Classroom;
GO
CREATE PROCEDURE usp_ReceiveDonation
 @donation_item_id INT,@camp_id INT,@user_id INT,@quantity DECIMAL(12,2)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRAN;
 IF @quantity<=0 THROW 51100,'Quantity must be positive.',1;
 INSERT Inventory(donation_item_id,camp_id,user_id,quantity_stocked,quantity_available,quantity_damaged,stock_status,stocked_at,last_updated)
 VALUES(@donation_item_id,@camp_id,@user_id,@quantity,@quantity,0,'Available',SYSDATETIME(),SYSDATETIME());
 SELECT CAST(SCOPE_IDENTITY() AS INT) AS inventory_id;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE PROCEDURE usp_AllocateAid
 @request_item_id INT,@inventory_id INT,@quantity DECIMAL(12,2),@user_id INT
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRAN;
 -- Lock request first, then stock, consistently for competing allocators.
 DECLARE @id INT,@lock INT;
 SELECT @lock=request_item_id FROM Request_Items WITH(UPDLOCK,HOLDLOCK) WHERE request_item_id=@request_item_id;
 SELECT @lock=inventory_id FROM Inventory WITH(UPDLOCK,HOLDLOCK) WHERE inventory_id=@inventory_id;
 INSERT Allocations(allocation_no,request_item_id,inventory_id,quantity_allocated,allocated_at,approved_at,status)
 VALUES(CONCAT('AL-',CONVERT(VARCHAR(36),NEWID())),@request_item_id,@inventory_id,@quantity,SYSDATETIME(),SYSDATETIME(),'Approved');
 SET @id=SCOPE_IDENTITY();
 INSERT Allocation_Users(allocation_id,user_id,role) VALUES(@id,@user_id,'Allocator'),(@id,@user_id,'Approver');
 SELECT @id AS allocation_id;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE PROCEDURE usp_CancelAllocation @allocation_id INT,@reason NVARCHAR(500)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF NULLIF(LTRIM(RTRIM(@reason)),'') IS NULL THROW 51101,'Cancellation reason is required.',1;
 UPDATE Allocations SET status='Cancelled',cancellation_reason=@reason WHERE allocation_id=@allocation_id AND status='Approved';
 IF @@ROWCOUNT=0 THROW 51102,'Approved allocation not found.',1;
END;
GO
CREATE PROCEDURE usp_RecordDelivery
 @allocation_id INT,@quantity DECIMAL(12,2),@receiver_name NVARCHAR(120),@receiver_cnic CHAR(13),@receiver_relation NVARCHAR(40),@proof_type NVARCHAR(40),@user_id INT
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRAN;
 DECLARE @id INT,@lock INT;
 SELECT @lock=allocation_id FROM Allocations WITH(UPDLOCK,HOLDLOCK) WHERE allocation_id=@allocation_id;
 INSERT Distributions(tracking_no,allocation_id,delivery_no,quantity_delivered,delivered_on,receiver_name,receiver_cnic,receiver_relation,proof_type,delivery_status)
 VALUES(CONCAT('TR-',CONVERT(VARCHAR(36),NEWID())),@allocation_id,CONCAT('DN-',LEFT(CONVERT(VARCHAR(36),NEWID()),12)),@quantity,SYSDATETIME(),@receiver_name,@receiver_cnic,@receiver_relation,@proof_type,'Delivered');
 SET @id=SCOPE_IDENTITY();
 INSERT Distribution_Users(distribution_id,user_id,role) VALUES(@id,@user_id,'Deliverer'),(@id,@user_id,'Verifier');
 SELECT @id AS distribution_id;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH
END;
GO
CREATE PROCEDURE usp_ReliefReport @from_date DATE,@to_date DATE,@period VARCHAR(12)='day'
AS
BEGIN
 SET NOCOUNT ON;
 IF @from_date>@to_date THROW 51103,'From date must be on or before To date.',1;
 IF @period NOT IN ('day','week','biweekly','month') THROW 51104,'Invalid reporting period.',1;
 SELECT CASE @period WHEN 'day' THEN CAST(delivered_on AS DATE)
 WHEN 'month' THEN DATEFROMPARTS(YEAR(delivered_on),MONTH(delivered_on),1)
 WHEN 'week' THEN DATEADD(day,(DATEDIFF(day,'19000101',delivered_on)/7)*7,CAST('19000101' AS DATE))
 ELSE DATEADD(day,(DATEDIFF(day,'19000101',delivered_on)/14)*14,CAST('19000101' AS DATE)) END AS period_start,
 item_name,unit,COUNT(*) AS deliveries,SUM(quantity_delivered) AS quantity_delivered
 FROM vw_DistributionHistory WHERE delivered_on>=@from_date AND delivered_on<DATEADD(day,1,@to_date)
 GROUP BY CASE @period WHEN 'day' THEN CAST(delivered_on AS DATE)
 WHEN 'month' THEN DATEFROMPARTS(YEAR(delivered_on),MONTH(delivered_on),1)
 WHEN 'week' THEN DATEADD(day,(DATEDIFF(day,'19000101',delivered_on)/7)*7,CAST('19000101' AS DATE))
 ELSE DATEADD(day,(DATEDIFF(day,'19000101',delivered_on)/14)*14,CAST('19000101' AS DATE)) END,item_name,unit
 ORDER BY period_start,item_name;
END;
GO
