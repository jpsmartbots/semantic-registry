-- Semantic Registry demo schema: workspace.supply_chain_demo
-- Idempotent (CREATE OR REPLACE) and evergreen (dates relative to current_date).
-- Designed numbers (memorize these):
--   SKU NC-500-10 @ DC-DAL: naive on-hand SUM = 8,400 units
--   governed available (released & unexpired, per rule) = 4,900 units
--   ...of which 900 are short-dated (expire within 30 days)
--   Revenue exposure across open exceptions = $3,700,000
CREATE SCHEMA IF NOT EXISTS workspace.supply_chain_demo;

CREATE OR REPLACE TABLE workspace.supply_chain_demo.products (
  product_id STRING COMMENT 'Product identifier',
  product_name STRING COMMENT 'Commercial product name',
  product_family STRING COMMENT 'Planning family the product rolls up to',
  launch_date DATE
) COMMENT 'Sellable products (brand level, one row per product)';
INSERT INTO workspace.supply_chain_demo.products VALUES
  ('P-100','NovaFlex','Pain Care', date_add(current_date(), -900)),
  ('P-200','CardioSure','Cardio Care', date_add(current_date(), -720)),
  ('P-300','GlucoBalance','Metabolic Care', date_add(current_date(), -540)),
  ('P-400','ImmunoShield','Immunology', date_add(current_date(), -360)),
  ('P-500','PediaGrow','Nutrition', date_add(current_date(), -180));

CREATE OR REPLACE TABLE workspace.supply_chain_demo.skus (
  sku_id STRING COMMENT 'Stock keeping unit id',
  product_id STRING COMMENT 'Parent product',
  sku_code STRING,
  pack_size INT COMMENT 'Units per pack',
  shelf_life_days INT COMMENT 'Total shelf life from manufacture',
  sku_status STRING COMMENT 'Lifecycle status of the SKU'
) COMMENT 'SKUs: the pack-level unit planning works at';
INSERT INTO workspace.supply_chain_demo.skus VALUES
  ('S-500-10','P-100','NC-500-10',10,720,'active'),
  ('S-500-30','P-100','NC-500-30',30,720,'active'),
  ('S-200-05','P-200','CS-200-05',5,540,'active'),
  ('S-200-20','P-200','CS-200-20',20,540,'active'),
  ('S-300-15','P-300','GB-300-15',15,365,'active'),
  ('S-300-60','P-300','GB-300-60',60,365,'pending_launch'),
  ('S-400-01','P-400','IS-400-01',1,180,'active'),
  ('S-400-04','P-400','IS-400-04',4,180,'active'),
  ('S-550-12','P-500','PG-550-12',12,900,'active'),
  ('S-110-10','P-100','NC-110-10',10,720,'discontinued');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.markets (
  market_id STRING,
  market_code STRING COMMENT 'Canonical market code',
  market_name STRING,
  region STRING COMMENT 'Commercial region',
  min_shelf_life_days INT COMMENT 'Minimum remaining shelf life this market accepts at receipt'
) COMMENT 'Markets a SKU can be eligible in, each with a shelf-life acceptance rule';
INSERT INTO workspace.supply_chain_demo.markets VALUES
  ('M-US','US','United States','NA',60),
  ('M-DE','DE','Germany','EMEA',90),
  ('M-JP','JP','Japan','APAC',120),
  ('M-BR','BR','Brazil','LATAM',75);

CREATE OR REPLACE TABLE workspace.supply_chain_demo.distribution_centers (
  dc_id STRING,
  dc_code STRING COMMENT 'Short DC code planners use',
  dc_name STRING,
  region STRING,
  dc_type STRING COMMENT 'regional | central | third_party'
) COMMENT 'Distribution centers holding finished-goods inventory';
INSERT INTO workspace.supply_chain_demo.distribution_centers VALUES
  ('DC-DAL','DAL','Dallas DC','NA','central'),
  ('DC-AMS','AMS','Amsterdam DC','EMEA','central'),
  ('DC-SIN','SIN','Singapore DC','APAC','regional'),
  ('DC-SAO','SAO','Sao Paulo 3PL','LATAM','third_party');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.suppliers (
  supplier_id STRING,
  supplier_name STRING,
  country STRING,
  approval_status STRING COMMENT 'approved | conditional | suspended'
) COMMENT 'Raw-material suppliers';
INSERT INTO workspace.supply_chain_demo.suppliers VALUES
  ('SUP-01','Helix Actives','DE','approved'),
  ('SUP-02','Pacifica Chem','SG','approved'),
  ('SUP-03','Andes Excipients','BR','conditional'),
  ('SUP-04','NorthPack Films','US','approved'),
  ('SUP-05','Meridian API','IN','suspended');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.inventory_lots (
  lot_id STRING COMMENT 'Manufacturing lot / batch id',
  sku_id STRING,
  dc_id STRING,
  quantity_units INT,
  manufacture_date DATE,
  expiry_date DATE,
  quality_status STRING COMMENT 'released | quarantine | quality_hold | blocked | expired'
) COMMENT 'Lot-level on-hand inventory with quality disposition and expiry';
INSERT INTO workspace.supply_chain_demo.inventory_lots VALUES
  -- The star: S-500-10 at DC-DAL. Naive SUM = 8400; governed available = 4900.
  ('L-1001','S-500-10','DC-DAL',4000, date_add(current_date(),-120), date_add(current_date(),600),'released'),
  ('L-1002','S-500-10','DC-DAL', 900, date_add(current_date(),-700), date_add(current_date(),20),'released'),
  ('L-1003','S-500-10','DC-DAL',1500, date_add(current_date(),-15),  date_add(current_date(),705),'quarantine'),
  ('L-1004','S-500-10','DC-DAL',1200, date_add(current_date(),-60),  date_add(current_date(),660),'quality_hold'),
  ('L-1005','S-500-10','DC-DAL', 800, date_add(current_date(),-800), date_add(current_date(),-80),'expired'),
  -- Other stock, mixed dispositions
  ('L-1101','S-500-30','DC-DAL',2600, date_add(current_date(),-90),  date_add(current_date(),630),'released'),
  ('L-1102','S-500-30','DC-AMS',1800, date_add(current_date(),-45),  date_add(current_date(),675),'released'),
  ('L-1201','S-200-05','DC-AMS',3200, date_add(current_date(),-30),  date_add(current_date(),510),'released'),
  ('L-1202','S-200-05','DC-AMS', 700, date_add(current_date(),-10),  date_add(current_date(),530),'quarantine'),
  ('L-1203','S-200-20','DC-AMS',1500, date_add(current_date(),-200), date_add(current_date(),340),'released'),
  ('L-1301','S-300-15','DC-SIN', 950, date_add(current_date(),-20),  date_add(current_date(),345),'released'),
  ('L-1302','S-300-15','DC-SIN', 400, date_add(current_date(),-25),  date_add(current_date(),340),'blocked'),
  ('L-1303','S-300-15','DC-SAO', 600, date_add(current_date(),-330), date_add(current_date(),35),'released'),
  ('L-1401','S-400-01','DC-SIN', 260, date_add(current_date(),-40),  date_add(current_date(),140),'released'),
  ('L-1402','S-400-04','DC-DAL', 320, date_add(current_date(),-70),  date_add(current_date(),110),'quality_hold'),
  ('L-1403','S-400-04','DC-AMS', 180, date_add(current_date(),-100), date_add(current_date(),80),'released'),
  ('L-1501','S-550-12','DC-SAO',2200, date_add(current_date(),-60),  date_add(current_date(),840),'released'),
  ('L-1502','S-550-12','DC-SAO', 500, date_add(current_date(),-820), date_add(current_date(),-40),'expired'),
  ('L-1503','S-550-12','DC-DAL',1100, date_add(current_date(),-30),  date_add(current_date(),870),'released'),
  ('L-1601','S-110-10','DC-DAL', 240, date_add(current_date(),-500), date_add(current_date(),220),'released');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.customer_orders (
  order_id STRING,
  customer_name STRING,
  market_code STRING,
  sku_id STRING,
  order_qty INT,
  requested_date DATE,
  committed_date DATE COMMENT 'Committed service window end',
  order_status STRING COMMENT 'open | shipped | delivered | cancelled'
) COMMENT 'Customer orders (committed demand)';
INSERT INTO workspace.supply_chain_demo.customer_orders VALUES
  ('O-9001','MedSupply North','US','S-500-10',1200, date_add(current_date(),7),  date_add(current_date(),14),'open'),
  ('O-9002','CarePoint Group','US','S-500-10', 800, date_add(current_date(),10), date_add(current_date(),17),'open'),
  ('O-9003','MedSupply North','US','S-500-30', 600, date_add(current_date(),5),  date_add(current_date(),12),'open'),
  ('O-9004','EuroPharm GmbH','DE','S-200-05', 900, date_add(current_date(),12), date_add(current_date(),21),'open'),
  ('O-9005','EuroPharm GmbH','DE','S-200-20', 400, date_add(current_date(),20), date_add(current_date(),27),'open'),
  ('O-9006','Nippon Health KK','JP','S-300-15', 500, date_add(current_date(),15), date_add(current_date(),25),'open'),
  ('O-9007','Brasil Distribuidora','BR','S-550-12',1000, date_add(current_date(),9), date_add(current_date(),18),'open'),
  ('O-9008','CarePoint Group','US','S-400-04', 150, date_add(current_date(),6),  date_add(current_date(),13),'open'),
  ('O-9009','MedSupply North','US','S-500-10', 700, date_add(current_date(),-20),date_add(current_date(),-12),'delivered'),
  ('O-9010','Nippon Health KK','JP','S-400-01', 120, date_add(current_date(),-8),date_add(current_date(),-1),'shipped'),
  ('O-9011','EuroPharm GmbH','DE','S-500-30', 300, date_add(current_date(),-30),date_add(current_date(),-22),'delivered'),
  ('O-9012','Brasil Distribuidora','BR','S-300-15', 250, date_add(current_date(),18),date_add(current_date(),28),'open'),
  ('O-9013','CarePoint Group','US','S-500-10', 400, date_add(current_date(),25), date_add(current_date(),32),'open'),
  ('O-9014','MedSupply North','US','S-550-12', 350, date_add(current_date(),11), date_add(current_date(),19),'open'),
  ('O-9015','EuroPharm GmbH','DE','S-500-10', 500, date_add(current_date(),30), date_add(current_date(),40),'cancelled');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.supply_exceptions (
  exception_id STRING,
  sku_id STRING,
  dc_id STRING,
  cause STRING COMMENT 'manufacturing_capacity | material_shortage | quality_hold | supplier_delay | logistics_delay | unexpected_demand',
  severity STRING COMMENT 'high | medium | low',
  revenue_exposure_usd DECIMAL(12,0) COMMENT 'Revenue at risk if unmitigated (NOT lost revenue)',
  raised_date DATE,
  exception_status STRING COMMENT 'open | mitigating | closed'
) COMMENT 'Supply exceptions raised when projected supply is below demand';
INSERT INTO workspace.supply_chain_demo.supply_exceptions VALUES
  ('E-501','S-500-10','DC-DAL','quality_hold','high',   750000, date_add(current_date(),-6),'open'),
  ('E-502','S-500-10','DC-DAL','material_shortage','high', 700000, date_add(current_date(),-4),'open'),
  ('E-503','S-200-05','DC-AMS','material_shortage','medium',500000, date_add(current_date(),-9),'open'),
  ('E-504','S-300-15','DC-SIN','manufacturing_capacity','high',900000, date_add(current_date(),-3),'open'),
  ('E-505','S-400-04','DC-DAL','supplier_delay','medium',  400000, date_add(current_date(),-12),'open'),
  ('E-506','S-550-12','DC-SAO','logistics_delay','low',    150000, date_add(current_date(),-2),'open'),
  ('E-507','S-500-30','DC-AMS','unexpected_demand','medium',300000, date_add(current_date(),-5),'open'),
  ('E-508','S-200-20','DC-AMS','logistics_delay','low',    120000, date_add(current_date(),-25),'closed'),
  ('E-509','S-400-01','DC-SIN','supplier_delay','medium',  220000, date_add(current_date(),-30),'closed'),
  ('E-510','S-300-15','DC-SAO','quality_hold','low',        90000, date_add(current_date(),-18),'mitigating');

CREATE OR REPLACE TABLE workspace.supply_chain_demo.demand_forecast (
  sku_id STRING,
  market_code STRING,
  forecast_month DATE COMMENT 'First day of the forecast month',
  statistical_units INT COMMENT 'System-generated statistical forecast',
  consensus_units INT COMMENT 'Approved consensus demand plan'
) COMMENT 'Monthly demand plan: statistical forecast vs approved consensus';
INSERT INTO workspace.supply_chain_demo.demand_forecast VALUES
  ('S-500-10','US', trunc(current_date(),'MM'), 2800, 3000),
  ('S-500-10','US', add_months(trunc(current_date(),'MM'),1), 2900, 3200),
  ('S-500-10','DE', trunc(current_date(),'MM'),  600,  650),
  ('S-500-30','US', trunc(current_date(),'MM'), 1400, 1500),
  ('S-200-05','DE', trunc(current_date(),'MM'), 2100, 2000),
  ('S-200-20','DE', trunc(current_date(),'MM'),  800,  900),
  ('S-300-15','JP', trunc(current_date(),'MM'),  950, 1000),
  ('S-300-15','BR', trunc(current_date(),'MM'),  300,  350),
  ('S-400-01','JP', trunc(current_date(),'MM'),  240,  250),
  ('S-400-04','US', trunc(current_date(),'MM'),  380,  400),
  ('S-550-12','BR', trunc(current_date(),'MM'), 1900, 2100),
  ('S-550-12','US', trunc(current_date(),'MM'),  500,  550);
