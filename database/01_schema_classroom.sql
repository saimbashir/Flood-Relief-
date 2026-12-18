-- Classroom format: standalone SQL Server schema for a fresh database.
-- This creates FloodRelief360_Classroom, the database used by the app.
CREATE DATABASE FloodRelief360_Classroom;
GO
USE FloodRelief360_Classroom;
GO
CREATE TABLE NGOs (
 ngo_id INT IDENTITY(1,1) PRIMARY KEY,
 name NVARCHAR(120) NOT NULL,
 registration_no NVARCHAR(60) NOT NULL UNIQUE,
 ngo_type NVARCHAR(40) NOT NULL,
 contact_person NVARCHAR(120) NULL,
 phone NVARCHAR(24) NULL,
 email NVARCHAR(160) NOT NULL UNIQUE,
 address NVARCHAR(250) NULL,
 city NVARCHAR(80) NULL,
 is_verified BIT NOT NULL,
 status NVARCHAR(30) NOT NULL,
 created_at DATETIME2 NOT NULL
);
GO

CREATE TABLE Users (
 user_id INT IDENTITY(1,1) PRIMARY KEY,
 ngo_id INT NULL REFERENCES NGOs(ngo_id),
 full_name NVARCHAR(120) NOT NULL,
 username NVARCHAR(60) NOT NULL UNIQUE,
 email NVARCHAR(160) NOT NULL UNIQUE,
 password_hash NVARCHAR(255) NOT NULL,
 cnic CHAR(13) NOT NULL UNIQUE,
 phone NVARCHAR(24) NULL,
 role NVARCHAR(30) NOT NULL,
 is_active BIT NOT NULL,
 last_login DATETIME2 NULL,
 created_at DATETIME2 NOT NULL,
 CHECK (role IN (N'Admin',N'NGOStaff',N'Volunteer',N'Donor',N'Family')),
 CHECK (cnic NOT LIKE '%[^0-9]%' AND LEN(cnic)=13)
);
GO

CREATE TABLE Affected_Areas (
 area_id INT IDENTITY(1,1) PRIMARY KEY,
 area_name NVARCHAR(120) NOT NULL,
 tehsil NVARCHAR(80) NULL,
 district NVARCHAR(80) NOT NULL,
 province NVARCHAR(80) NOT NULL,
 flood_severity NVARCHAR(20) NOT NULL,
 flood_start_date DATE NOT NULL,
 accessibility_status NVARCHAR(30) NOT NULL,
 status NVARCHAR(30) NOT NULL,
 created_at DATETIME2 NOT NULL,
 CHECK (flood_severity IN (N'Low',N'Medium',N'High',N'Critical'))
);
GO

CREATE TABLE Relief_Camps (
 camp_id INT IDENTITY(1,1) PRIMARY KEY,
 camp_code NVARCHAR(30) NOT NULL UNIQUE,
 area_id INT NOT NULL REFERENCES Affected_Areas(area_id),
 ngo_id INT NOT NULL REFERENCES NGOs(ngo_id),
 user_id INT NULL REFERENCES Users(user_id),
 camp_name NVARCHAR(120) NOT NULL,
 camp_type NVARCHAR(40) NOT NULL,
 address NVARCHAR(250) NULL,
 capacity INT NOT NULL,
 contact_phone NVARCHAR(24) NULL,
 status NVARCHAR(30) NOT NULL,
 opened_on DATE NOT NULL,
 created_at DATETIME2 NOT NULL,
 CHECK (capacity > 0)
);
GO

CREATE TABLE Families (
 family_id INT IDENTITY(1,1) PRIMARY KEY,
 area_id INT NOT NULL REFERENCES Affected_Areas(area_id),
 camp_id INT NULL REFERENCES Relief_Camps(camp_id),
 cnic CHAR(13) NOT NULL UNIQUE,
 head_name NVARCHAR(120) NOT NULL,
 head_gender NVARCHAR(20) NOT NULL,
 phone NVARCHAR(24) NULL,
 family_size INT NOT NULL,
 children_count INT NOT NULL,
 elderly_count INT NOT NULL,
 address NVARCHAR(250) NULL,
 housing_status NVARCHAR(40) NOT NULL,
 verification_status NVARCHAR(30) NOT NULL,
 verification_notes NVARCHAR(500) NULL,
 registered_at DATETIME2 NOT NULL,
 CHECK (verification_status IN (N'Pending',N'Verified',N'Rejected')),
 CHECK (cnic NOT LIKE '%[^0-9]%' AND LEN(cnic)=13),
 CHECK (family_size > 0),
 CHECK (children_count >= 0),
 CHECK (elderly_count >= 0),
 CHECK (children_count + elderly_count <= family_size)
);
GO

CREATE TABLE Items (
 item_id INT IDENTITY(1,1) PRIMARY KEY,
 item_code NVARCHAR(30) NOT NULL UNIQUE,
 item_name NVARCHAR(100) NOT NULL UNIQUE,
 category NVARCHAR(40) NOT NULL,
 unit NVARCHAR(20) NOT NULL,
 is_perishable BIT NOT NULL,
 reorder_level DECIMAL(12,2) NOT NULL,
 max_per_family DECIMAL(12,2) NOT NULL,
 description NVARCHAR(500) NULL,
 created_at DATETIME2 NOT NULL,
 CHECK (reorder_level >= 0),
 CHECK (max_per_family > 0)
);
GO

CREATE TABLE Donations (
 donation_id INT IDENTITY(1,1) PRIMARY KEY,
 receipt_no NVARCHAR(40) NOT NULL UNIQUE,
 ngo_id INT NOT NULL REFERENCES NGOs(ngo_id),
 donor_name NVARCHAR(120) NOT NULL,
 donor_type NVARCHAR(40) NOT NULL,
 donor_phone NVARCHAR(24) NULL,
 donor_email NVARCHAR(160) NULL,
 donation_date DATE NOT NULL,
 received_at DATETIME2 NULL,
 verified_at DATETIME2 NULL,
 status NVARCHAR(30) NOT NULL,
 rejection_reason NVARCHAR(500) NULL,
 CHECK (status IN (N'Offered',N'Received',N'Verified',N'Rejected'))
);
GO

CREATE TABLE Donation_Items (
 donation_item_id INT IDENTITY(1,1) PRIMARY KEY,
 donation_id INT NOT NULL REFERENCES Donations(donation_id),
 item_id INT NOT NULL REFERENCES Items(item_id),
 quantity_offered DECIMAL(12,2) NOT NULL,
 quantity_accepted DECIMAL(12,2) NOT NULL,
 item_condition NVARCHAR(30) NOT NULL,
 expiry_date DATE NULL,
 inspection_notes NVARCHAR(500) NULL,
 CHECK (quantity_offered > 0),
 CHECK (quantity_accepted >= 0 AND quantity_accepted <= quantity_offered)
);
GO

CREATE TABLE Aid_Requests (
 request_id INT IDENTITY(1,1) PRIMARY KEY,
 request_no NVARCHAR(40) NOT NULL UNIQUE,
 family_id INT NOT NULL REFERENCES Families(family_id),
 camp_id INT NOT NULL REFERENCES Relief_Camps(camp_id),
 duplicate_of INT NULL REFERENCES Aid_Requests(request_id),
 request_date DATE NOT NULL,
 priority NVARCHAR(20) NOT NULL,
 required_by DATE NOT NULL,
 status NVARCHAR(30) NOT NULL,
 review_date DATETIME2 NULL,
 rejection_reason NVARCHAR(500) NULL,
 remarks NVARCHAR(500) NULL,
 CHECK (priority IN (N'Low',N'Normal',N'High',N'Urgent')),
 CHECK (status IN (N'Pending',N'Approved',N'Rejected',N'Fulfilled',N'Withdrawn')),
 CHECK (duplicate_of IS NULL OR duplicate_of <> request_id),
 CHECK (required_by >= request_date)
);
GO

CREATE TABLE Request_Items (
 request_item_id INT IDENTITY(1,1) PRIMARY KEY,
 request_id INT NOT NULL REFERENCES Aid_Requests(request_id),
 item_id INT NOT NULL REFERENCES Items(item_id),
 quantity_requested DECIMAL(12,2) NOT NULL,
 quantity_approved DECIMAL(12,2) NOT NULL,
 justification NVARCHAR(500) NULL,
 status NVARCHAR(30) NOT NULL,
 CHECK (status IN (N'Pending',N'Approved',N'Rejected')),
 CHECK (quantity_requested > 0),
 CHECK (quantity_approved >= 0 AND quantity_approved <= quantity_requested),
 UNIQUE (request_id,item_id)
);
GO

CREATE TABLE Inventory (
 inventory_id INT IDENTITY(1,1) PRIMARY KEY,
 donation_item_id INT NOT NULL REFERENCES Donation_Items(donation_item_id),
 camp_id INT NOT NULL REFERENCES Relief_Camps(camp_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 quantity_stocked DECIMAL(12,2) NOT NULL,
 quantity_available DECIMAL(12,2) NOT NULL,
 quantity_damaged DECIMAL(12,2) NOT NULL,
 stock_status NVARCHAR(30) NOT NULL,
 stocked_at DATETIME2 NOT NULL,
 last_updated DATETIME2 NOT NULL,
 CHECK (stock_status IN (N'Available',N'Depleted',N'Quarantined')),
 CHECK (quantity_stocked > 0),
 CHECK (quantity_available >= 0),
 CHECK (quantity_damaged >= 0),
 CHECK (quantity_available + quantity_damaged <= quantity_stocked),
 UNIQUE (donation_item_id)
);
GO

CREATE TABLE Allocations (
 allocation_id INT IDENTITY(1,1) PRIMARY KEY,
 allocation_no NVARCHAR(40) NOT NULL UNIQUE,
 request_item_id INT NOT NULL REFERENCES Request_Items(request_item_id),
 inventory_id INT NOT NULL REFERENCES Inventory(inventory_id),
 quantity_allocated DECIMAL(12,2) NOT NULL,
 allocated_at DATETIME2 NOT NULL,
 approved_at DATETIME2 NULL,
 status NVARCHAR(30) NOT NULL,
 cancellation_reason NVARCHAR(500) NULL,
 CHECK (status IN (N'Approved',N'Completed',N'Cancelled')),
 CHECK (quantity_allocated > 0)
);
GO

CREATE TABLE Distributions (
 distribution_id INT IDENTITY(1,1) PRIMARY KEY,
 tracking_no NVARCHAR(40) NOT NULL UNIQUE,
 allocation_id INT NOT NULL REFERENCES Allocations(allocation_id),
 delivery_no NVARCHAR(40) NOT NULL,
 quantity_delivered DECIMAL(12,2) NOT NULL,
 delivered_on DATETIME2 NOT NULL,
 receiver_name NVARCHAR(120) NOT NULL,
 receiver_cnic CHAR(13) NOT NULL,
 receiver_relation NVARCHAR(40) NOT NULL,
 proof_type NVARCHAR(40) NOT NULL,
 delivery_status NVARCHAR(30) NOT NULL,
 CHECK (delivery_status IN (N'Delivered')),
 CHECK (quantity_delivered > 0),
 CHECK (LEN(receiver_cnic)=13 AND receiver_cnic NOT LIKE '%[^0-9]%')
);
GO

CREATE TABLE Donation_Users (
 donation_user_id INT IDENTITY(1,1) PRIMARY KEY,
 donation_id INT NOT NULL REFERENCES Donations(donation_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 role NVARCHAR(30) NOT NULL,
 CHECK (role IN (N'Donor',N'Receiver',N'Verifier')),
 UNIQUE (donation_id,role)
);
GO

CREATE TABLE Family_Users (
 family_user_id INT IDENTITY(1,1) PRIMARY KEY,
 family_id INT NOT NULL REFERENCES Families(family_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 role NVARCHAR(30) NOT NULL,
 CHECK (role IN (N'Registrar',N'Verifier',N'Household')),
 UNIQUE (family_id,role)
);
GO

CREATE TABLE Request_Users (
 request_user_id INT IDENTITY(1,1) PRIMARY KEY,
 request_id INT NOT NULL REFERENCES Aid_Requests(request_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 role NVARCHAR(30) NOT NULL,
 CHECK (role IN (N'Submitter',N'Reviewer')),
 UNIQUE (request_id,role)
);
GO

CREATE TABLE Allocation_Users (
 allocation_user_id INT IDENTITY(1,1) PRIMARY KEY,
 allocation_id INT NOT NULL REFERENCES Allocations(allocation_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 role NVARCHAR(30) NOT NULL,
 CHECK (role IN (N'Allocator',N'Approver',N'FieldVolunteer')),
 UNIQUE (allocation_id,role)
);
GO

CREATE TABLE Distribution_Users (
 distribution_user_id INT IDENTITY(1,1) PRIMARY KEY,
 distribution_id INT NOT NULL REFERENCES Distributions(distribution_id),
 user_id INT NOT NULL REFERENCES Users(user_id),
 role NVARCHAR(30) NOT NULL,
 CHECK (role IN (N'Deliverer',N'Verifier')),
 UNIQUE (distribution_id,role)
);
GO
