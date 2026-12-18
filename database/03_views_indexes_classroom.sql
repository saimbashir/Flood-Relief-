-- Run once after the classroom demo data. Creates 3 reusable views and 5 indexes.
USE FloodRelief360_Classroom;
GO
CREATE VIEW vw_Stock AS
 SELECT v.inventory_id,c.camp_name,c.camp_id,i.item_name,i.item_id,i.unit,
 v.quantity_stocked,v.quantity_available,v.quantity_damaged,v.stock_status,di.expiry_date,
 CASE WHEN v.quantity_available <= i.reorder_level THEN 1 ELSE 0 END AS low_stock
 FROM Inventory v JOIN Donation_Items di ON di.donation_item_id=v.donation_item_id
 JOIN Items i ON i.item_id=di.item_id JOIN Relief_Camps c ON c.camp_id=v.camp_id;
GO
CREATE VIEW vw_RequestProgress AS
 SELECT r.request_id,r.request_no,f.head_name,c.camp_name,r.priority,r.status,r.request_date,
 ri.request_item_id,i.item_name,ri.quantity_requested,ri.quantity_approved,
 COALESCE(a.allocated,0) AS quantity_allocated,COALESCE(d.delivered,0) AS quantity_delivered
 FROM Aid_Requests r JOIN Families f ON f.family_id=r.family_id
 JOIN Relief_Camps c ON c.camp_id=r.camp_id
 JOIN Request_Items ri ON ri.request_id=r.request_id JOIN Items i ON i.item_id=ri.item_id
 OUTER APPLY (SELECT SUM(quantity_allocated) allocated FROM Allocations WHERE request_item_id=ri.request_item_id AND status<>'Cancelled') a
 OUTER APPLY (SELECT SUM(d.quantity_delivered) delivered FROM Distributions d JOIN Allocations a ON a.allocation_id=d.allocation_id WHERE a.request_item_id=ri.request_item_id) d;
GO
CREATE VIEW vw_DistributionHistory AS
 SELECT d.distribution_id,d.tracking_no,d.delivered_on,d.quantity_delivered,d.receiver_name,d.delivery_status,
 r.request_no,f.head_name,c.camp_name,i.item_name,i.unit,n.name AS ngo_name
 FROM Distributions d JOIN Allocations a ON a.allocation_id=d.allocation_id
 JOIN Request_Items ri ON ri.request_item_id=a.request_item_id JOIN Items i ON i.item_id=ri.item_id
 JOIN Aid_Requests r ON r.request_id=ri.request_id JOIN Families f ON f.family_id=r.family_id
 JOIN Relief_Camps c ON c.camp_id=r.camp_id JOIN NGOs n ON n.ngo_id=c.ngo_id;
GO





GO
CREATE INDEX IX_Request_DateStatus ON Aid_Requests(request_date,status) INCLUDE(family_id,camp_id,priority);
CREATE INDEX IX_Inventory_Camp ON Inventory(camp_id,stock_status) INCLUDE(quantity_available,donation_item_id);
CREATE INDEX IX_Distribution_Date ON Distributions(delivered_on) INCLUDE(allocation_id,quantity_delivered);
CREATE INDEX IX_Allocation_Request ON Allocations(request_item_id,status) INCLUDE(quantity_allocated);
CREATE INDEX IX_Family_Area ON Families(area_id,verification_status);
