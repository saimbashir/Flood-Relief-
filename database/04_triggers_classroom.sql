-- Run once after the classroom tables and demo records.
USE FloodRelief360_Classroom;
GO
-- Multi-row safe. Serializes concurrent intake against each donation line.
CREATE TRIGGER tr_Inventory_Validate ON Inventory AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted v JOIN Donation_Items di WITH(UPDLOCK,HOLDLOCK) ON di.donation_item_id=v.donation_item_id
 JOIN Donations d ON d.donation_id=di.donation_id JOIN Relief_Camps c ON c.camp_id=v.camp_id
 WHERE d.status<>'Verified' OR di.quantity_accepted < v.quantity_stocked OR c.ngo_id<>d.ngo_id OR (di.expiry_date IS NOT NULL AND di.expiry_date<CAST(GETDATE() AS DATE)))
 THROW 51000,'Stock requires a verified donation, valid expiry, matching NGO and sufficient accepted quantity.',1;
END;
GO
CREATE TRIGGER tr_Request_Consistency ON Aid_Requests AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted r JOIN Families f ON f.family_id=r.family_id
 JOIN Relief_Camps c ON c.camp_id=r.camp_id WHERE c.area_id<>f.area_id)
 THROW 51001,'The request camp must serve the family affected area.',1;
 IF EXISTS(SELECT 1 FROM inserted r JOIN Aid_Requests original ON original.request_id=r.duplicate_of WHERE original.family_id<>r.family_id)
 THROW 51002,'Duplicate reference must belong to the same family.',1;
END;
GO
-- Reserve inventory atomically on INSERT; concurrent requests cannot overspend stock.
CREATE TRIGGER tr_Allocation_Reserve ON Allocations AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted a JOIN Request_Items ri WITH(UPDLOCK,HOLDLOCK) ON ri.request_item_id=a.request_item_id
 JOIN Aid_Requests r ON r.request_id=ri.request_id JOIN Families f ON f.family_id=r.family_id
 JOIN Inventory v ON v.inventory_id=a.inventory_id JOIN Donation_Items di ON di.donation_item_id=v.donation_item_id
 WHERE a.status<>'Approved' OR r.status<>'Approved' OR ri.status<>'Approved' OR f.verification_status<>'Verified'
 OR ri.item_id<>di.item_id OR r.camp_id<>v.camp_id OR v.stock_status<>'Available' OR (di.expiry_date IS NOT NULL AND di.expiry_date<CAST(GETDATE() AS DATE)))
 THROW 51003,'Allocation requires approved request, verified family, matching item/camp and usable stock.',1;
 IF EXISTS(SELECT 1 FROM Request_Items ri JOIN (SELECT DISTINCT request_item_id FROM inserted) z ON z.request_item_id=ri.request_item_id
 WHERE (SELECT SUM(quantity_allocated) FROM Allocations WHERE request_item_id=ri.request_item_id AND status<>'Cancelled')>ri.quantity_approved)
 THROW 51004,'Allocation exceeds the approved request quantity.',1;
 UPDATE v WITH(UPDLOCK) SET quantity_available=v.quantity_available-x.qty,last_updated=SYSDATETIME(),
 stock_status=CASE WHEN v.quantity_available-x.qty=0 THEN 'Depleted' ELSE 'Available' END
 FROM Inventory v JOIN (SELECT inventory_id,SUM(quantity_allocated) qty FROM inserted GROUP BY inventory_id) x ON x.inventory_id=v.inventory_id;
END;
GO
CREATE TRIGGER tr_Allocation_Immutable ON Allocations AFTER UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.allocation_id=d.allocation_id
 WHERE i.allocation_id IS NULL OR i.quantity_allocated<>d.quantity_allocated OR i.inventory_id<>d.inventory_id OR i.request_item_id<>d.request_item_id
 OR NOT (i.status=d.status OR (d.status='Approved' AND i.status IN ('Completed','Cancelled'))))
 THROW 51005,'Allocation lines are immutable; use the cancellation procedure.',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN deleted d ON i.allocation_id=d.allocation_id JOIN Distributions x ON x.allocation_id=i.allocation_id
 WHERE i.status='Cancelled' AND d.status<>'Cancelled') THROW 51006,'Delivered allocations cannot be cancelled.',1;
 UPDATE v SET quantity_available=v.quantity_available+x.qty,stock_status='Available',last_updated=SYSDATETIME()
 FROM Inventory v JOIN (SELECT i.inventory_id,SUM(i.quantity_allocated) qty FROM inserted i JOIN deleted d ON i.allocation_id=d.allocation_id
 WHERE i.status='Cancelled' AND d.status<>'Cancelled' GROUP BY i.inventory_id) x ON x.inventory_id=v.inventory_id;
END;
GO
CREATE TRIGGER tr_Distribution_Validate ON Distributions AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted d JOIN Allocations a WITH(UPDLOCK,HOLDLOCK) ON a.allocation_id=d.allocation_id
 WHERE a.status<>'Approved' OR (SELECT SUM(quantity_delivered) FROM Distributions WHERE allocation_id=a.allocation_id)>a.quantity_allocated)
 THROW 51007,'Delivery exceeds allocation or allocation is not approved.',1;
 UPDATE a SET status='Completed' FROM Allocations a JOIN (SELECT DISTINCT allocation_id FROM inserted) x ON x.allocation_id=a.allocation_id
 WHERE (SELECT SUM(quantity_delivered) FROM Distributions WHERE allocation_id=a.allocation_id)=a.quantity_allocated;
 UPDATE r SET status='Fulfilled' FROM Aid_Requests r WHERE r.status='Approved'
 AND EXISTS(SELECT 1 FROM Request_Items ri WHERE ri.request_id=r.request_id AND ri.status='Approved')
 AND NOT EXISTS(SELECT 1 FROM Request_Items ri WHERE ri.request_id=r.request_id AND ri.status='Approved' AND ri.quantity_approved>
 COALESCE((SELECT SUM(d.quantity_delivered) FROM Distributions d JOIN Allocations a ON a.allocation_id=d.allocation_id WHERE a.request_item_id=ri.request_item_id),0));
END;
GO
CREATE TRIGGER tr_Distribution_Immutable ON Distributions AFTER UPDATE,DELETE AS
BEGIN
 THROW 51008,'Delivery records are immutable audit records.',1;
END;
GO
