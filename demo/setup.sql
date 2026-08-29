-- Norvale Components demo schema: workspace.norvale_scm
-- Idempotent (CREATE OR REPLACE) and evergreen (dates relative to current_date).
-- Designed numbers (memorize):
--   Part PM-840 @ DC-DAL: naive on-hand SUM = 8,400 units
--   governed shippable (released & date-code valid) = 4,900 units
--   ...of which 900 are date-code restricted for automotive within 30 days
--   Open revenue exposure across exceptions = $3,700,000
CREATE SCHEMA IF NOT EXISTS workspace.norvale_scm;

CREATE OR REPLACE TABLE workspace.norvale_scm.products (
  product_id STRING COMMENT 'Product family identifier',
  product_name STRING COMMENT 'Product family name',
  product_line STRING COMMENT 'Business line the family rolls up to',
  launch_date DATE
) COMMENT 'Product families (planning rollup level)';
INSERT INTO workspace.norvale_scm.products VALUES
  ('PF-100','PowerMod 800 Series','Power Modules', date_add(current_date(), -900)),
  ('PF-200','VeloLink High-Speed Connectors','Connectivity', date_add(current_date(), -720)),
  ('PF-300','TorqSense Rotary Sensors','Sensing', date_add(current_date(), -540)),
  ('PF-400','ArcShield Circuit Protection','Power Modules', date_add(current_date(), -360)),
  ('PF-500','MicroFit Board Connectors','Connectivity', date_add(current_date(), -180));

CREATE OR REPLACE TABLE workspace.norvale_scm.parts (
  part_id STRING COMMENT 'Internal part identifier',
  product_id STRING COMMENT 'Parent product family',
  part_number STRING COMMENT 'Customer-facing part number',
  package_type STRING COMMENT 'tray | tape_reel | tube | bulk',
  date_code_life_days INT COMMENT 'Days from date code before solderability restrictions apply',
  part_status STRING COMMENT 'active | npi | eol'
) COMMENT 'Sellable part numbers (the unit planning works at)';
INSERT INTO workspace.norvale_scm.parts VALUES
  ('PT-840','PF-100','PM-840','tray',720,'active'),
  ('PT-845','PF-100','PM-845','tray',720,'active'),
  ('PT-210','PF-200','VL-210-28G','tape_reel',540,'active'),
  ('PT-215','PF-200','VL-215-56G','tape_reel',540,'active'),
  ('PT-330','PF-300','TS-330-R','tube',365,'active'),
  ('PT-335','PF-300','TS-335-RH','tube',365,'npi'),
  ('PT-410','PF-400','AS-410','tray',180,'active'),
  ('PT-415','PF-400','AS-415-HV','tray',180,'active'),
  ('PT-520','PF-500','MF-520-40','tape_reel',900,'active'),
  ('PT-110','PF-100','PM-110','tray',720,'eol');

CREATE OR REPLACE TABLE workspace.norvale_scm.customer_segments (
  segment_id STRING,
  segment_code STRING COMMENT 'Canonical customer segment code',
  segment_name STRING,
  region_mix STRING COMMENT 'Primary demand region',
  max_date_code_age_days INT COMMENT 'Oldest date code this segment accepts at receipt'
) COMMENT 'Customer segments, each with a date-code acceptance policy';
INSERT INTO workspace.norvale_scm.customer_segments VALUES
  ('SEG-AUTO','automotive','Automotive OEM & Tier-1','NA',365),
  ('SEG-AERO','aerospace','Aerospace & Defense','EMEA',540),
  ('SEG-IND','industrial','Industrial Automation','APAC',1095),
  ('SEG-DIST','distribution','Broadline Distribution','GLOBAL',730);

CREATE OR REPLACE TABLE workspace.norvale_scm.distribution_centers (
  dc_id STRING,
  dc_code STRING COMMENT 'Short DC code planners use',
  dc_name STRING,
  region STRING,
  dc_type STRING COMMENT 'regional | central | third_party'
) COMMENT 'Distribution centers holding finished-goods inventory';
INSERT INTO workspace.norvale_scm.distribution_centers VALUES
  ('DC-DAL','DAL','Dallas DC','NA','central'),
  ('DC-AMS','AMS','Amsterdam DC','EMEA','central'),
  ('DC-SIN','SIN','Singapore DC','APAC','regional'),
  ('DC-SAO','SAO','Sao Paulo 3PL','LATAM','third_party');

CREATE OR REPLACE TABLE workspace.norvale_scm.suppliers (
  supplier_id STRING,
  supplier_name STRING,
  country STRING,
  approval_status STRING COMMENT 'approved | conditional | suspended'
) COMMENT 'Raw-material and component suppliers';
INSERT INTO workspace.norvale_scm.suppliers VALUES
  ('SUP-01','Helix Copper Alloys','DE','approved'),
  ('SUP-02','Pacifica Polymers','SG','approved'),
  ('SUP-03','Andes Plating Chem','BR','conditional'),
  ('SUP-04','NorthPack Carriers','US','approved'),
  ('SUP-05','Meridian Magnetics','IN','suspended');

CREATE OR REPLACE TABLE workspace.norvale_scm.inventory_lots (
  lot_id STRING COMMENT 'Manufacturing lot id (date-code controlled)',
  part_id STRING,
  dc_id STRING,
  quantity_units INT,
  date_code DATE COMMENT 'Manufacture date code of the lot',
  date_code_expiry DATE COMMENT 'Date after which solderability restrictions apply',
  quality_status STRING COMMENT 'released | quarantine | quality_hold | blocked | date_code_expired'
) COMMENT 'Lot-level on-hand inventory with quality disposition and date-code aging';
INSERT INTO workspace.norvale_scm.inventory_lots VALUES
  -- The star: PM-840 (PT-840) at DC-DAL. Naive SUM = 8400; governed shippable = 4900.
  ('L-1001','PT-840','DC-DAL',4000, date_add(current_date(),-120), date_add(current_date(),600),'released'),
  ('L-1002','PT-840','DC-DAL', 900, date_add(current_date(),-700), date_add(current_date(),20),'released'),
  ('L-1003','PT-840','DC-DAL',1500, date_add(current_date(),-15),  date_add(current_date(),705),'quarantine'),
  ('L-1004','PT-840','DC-DAL',1200, date_add(current_date(),-60),  date_add(current_date(),660),'quality_hold'),
  ('L-1005','PT-840','DC-DAL', 800, date_add(current_date(),-800), date_add(current_date(),-80),'date_code_expired'),
  -- Other stock, mixed dispositions
  ('L-1101','PT-845','DC-DAL',2600, date_add(current_date(),-90),  date_add(current_date(),630),'released'),
  ('L-1102','PT-845','DC-AMS',1800, date_add(current_date(),-45),  date_add(current_date(),675),'released'),
  ('L-1201','PT-210','DC-AMS',3200, date_add(current_date(),-30),  date_add(current_date(),510),'released'),
  ('L-1202','PT-210','DC-AMS', 700, date_add(current_date(),-10),  date_add(current_date(),530),'quarantine'),
  ('L-1203','PT-215','DC-AMS',1500, date_add(current_date(),-200), date_add(current_date(),340),'released'),
  ('L-1301','PT-330','DC-SIN', 950, date_add(current_date(),-20),  date_add(current_date(),345),'released'),
  ('L-1302','PT-330','DC-SIN', 400, date_add(current_date(),-25),  date_add(current_date(),340),'blocked'),
  ('L-1303','PT-330','DC-SAO', 600, date_add(current_date(),-330), date_add(current_date(),35),'released'),
  ('L-1401','PT-410','DC-SIN', 260, date_add(current_date(),-40),  date_add(current_date(),140),'released'),
  ('L-1402','PT-415','DC-DAL', 320, date_add(current_date(),-70),  date_add(current_date(),110),'quality_hold'),
  ('L-1403','PT-415','DC-AMS', 180, date_add(current_date(),-100), date_add(current_date(),80),'released'),
  ('L-1501','PT-520','DC-SAO',2200, date_add(current_date(),-60),  date_add(current_date(),840),'released'),
  ('L-1502','PT-520','DC-SAO', 500, date_add(current_date(),-820), date_add(current_date(),-40),'date_code_expired'),
  ('L-1503','PT-520','DC-DAL',1100, date_add(current_date(),-30),  date_add(current_date(),870),'released'),
  ('L-1601','PT-110','DC-DAL', 240, date_add(current_date(),-500), date_add(current_date(),220),'released');

CREATE OR REPLACE TABLE workspace.norvale_scm.customer_orders (
  order_id STRING,
  customer_name STRING,
  segment_code STRING COMMENT 'Customer segment placing the order',
  part_id STRING,
  order_qty INT,
  requested_date DATE,
  committed_date DATE COMMENT 'Committed delivery window end',
  order_status STRING COMMENT 'open | shipped | delivered | cancelled'
) COMMENT 'Customer orders (committed demand)';
INSERT INTO workspace.norvale_scm.customer_orders VALUES
  ('O-9001','Detroit Drive Systems','automotive','PT-840',1200, date_add(current_date(),7),  date_add(current_date(),14),'open'),
  ('O-9002','Bavaria Mobility Tier1','automotive','PT-840', 800, date_add(current_date(),10), date_add(current_date(),17),'open'),
  ('O-9003','Detroit Drive Systems','automotive','PT-845', 600, date_add(current_date(),5),  date_add(current_date(),12),'open'),
  ('O-9004','Rhein Automation GmbH','industrial','PT-210', 900, date_add(current_date(),12), date_add(current_date(),21),'open'),
  ('O-9005','Rhein Automation GmbH','industrial','PT-215', 400, date_add(current_date(),20), date_add(current_date(),27),'open'),
  ('O-9006','Nagoya Robotics KK','industrial','PT-330', 500, date_add(current_date(),15), date_add(current_date(),25),'open'),
  ('O-9007','Meridian Distribution','distribution','PT-520',1000, date_add(current_date(),9), date_add(current_date(),18),'open'),
  ('O-9008','AeroWorks Systems','aerospace','PT-415', 150, date_add(current_date(),6),  date_add(current_date(),13),'open'),
  ('O-9009','Detroit Drive Systems','automotive','PT-840', 700, date_add(current_date(),-20),date_add(current_date(),-12),'delivered'),
  ('O-9010','Nagoya Robotics KK','industrial','PT-410', 120, date_add(current_date(),-8),date_add(current_date(),-1),'shipped'),
  ('O-9011','Rhein Automation GmbH','industrial','PT-845', 300, date_add(current_date(),-30),date_add(current_date(),-22),'delivered'),
  ('O-9012','Meridian Distribution','distribution','PT-330', 250, date_add(current_date(),18),date_add(current_date(),28),'open'),
  ('O-9013','Bavaria Mobility Tier1','automotive','PT-840', 400, date_add(current_date(),25), date_add(current_date(),32),'open'),
  ('O-9014','Meridian Distribution','distribution','PT-520', 350, date_add(current_date(),11), date_add(current_date(),19),'open'),
  ('O-9015','Rhein Automation GmbH','industrial','PT-840', 500, date_add(current_date(),30), date_add(current_date(),40),'cancelled');

CREATE OR REPLACE TABLE workspace.norvale_scm.supply_exceptions (
  exception_id STRING,
  part_id STRING,
  dc_id STRING,
  cause STRING COMMENT 'manufacturing_capacity | material_shortage | quality_hold | supplier_delay | logistics_delay | unexpected_demand',
  severity STRING COMMENT 'high | medium | low',
  revenue_exposure_usd DECIMAL(12,0) COMMENT 'Revenue at risk if unmitigated (NOT lost revenue)',
  raised_date DATE,
  exception_status STRING COMMENT 'open | mitigating | closed'
) COMMENT 'Supply exceptions raised when projected supply is below demand';
INSERT INTO workspace.norvale_scm.supply_exceptions VALUES
  ('E-501','PT-840','DC-DAL','quality_hold','high',   750000, date_add(current_date(),-6),'open'),
  ('E-502','PT-840','DC-DAL','material_shortage','high', 700000, date_add(current_date(),-4),'open'),
  ('E-503','PT-210','DC-AMS','material_shortage','medium',500000, date_add(current_date(),-9),'open'),
  ('E-504','PT-330','DC-SIN','manufacturing_capacity','high',900000, date_add(current_date(),-3),'open'),
  ('E-505','PT-415','DC-DAL','supplier_delay','medium',  400000, date_add(current_date(),-12),'open'),
  ('E-506','PT-520','DC-SAO','logistics_delay','low',    150000, date_add(current_date(),-2),'open'),
  ('E-507','PT-845','DC-AMS','unexpected_demand','medium',300000, date_add(current_date(),-5),'open'),
  ('E-508','PT-215','DC-AMS','logistics_delay','low',    120000, date_add(current_date(),-25),'closed'),
  ('E-509','PT-410','DC-SIN','supplier_delay','medium',  220000, date_add(current_date(),-30),'closed'),
  ('E-510','PT-330','DC-SAO','quality_hold','low',        90000, date_add(current_date(),-18),'mitigating');

CREATE OR REPLACE TABLE workspace.norvale_scm.demand_forecast (
  part_id STRING,
  segment_code STRING,
  forecast_month DATE COMMENT 'First day of the forecast month',
  statistical_units INT COMMENT 'System-generated statistical forecast',
  consensus_units INT COMMENT 'Approved consensus demand plan'
) COMMENT 'Monthly demand plan: statistical forecast vs approved consensus';
INSERT INTO workspace.norvale_scm.demand_forecast VALUES
  ('PT-840','automotive', trunc(current_date(),'MM'), 2800, 3000),
  ('PT-840','automotive', add_months(trunc(current_date(),'MM'),1), 2900, 3200),
  ('PT-840','industrial', trunc(current_date(),'MM'),  600,  650),
  ('PT-845','automotive', trunc(current_date(),'MM'), 1400, 1500),
  ('PT-210','industrial', trunc(current_date(),'MM'), 2100, 2000),
  ('PT-215','industrial', trunc(current_date(),'MM'),  800,  900),
  ('PT-330','industrial', trunc(current_date(),'MM'),  950, 1000),
  ('PT-330','distribution', trunc(current_date(),'MM'),  300,  350),
  ('PT-410','industrial', trunc(current_date(),'MM'),  240,  250),
  ('PT-415','aerospace', trunc(current_date(),'MM'),  380,  400),
  ('PT-520','distribution', trunc(current_date(),'MM'), 1900, 2100),
  ('PT-520','automotive', trunc(current_date(),'MM'),  500,  550);

-- Priya's pre-existing Metric View (Scene 2: `registry import` pulls this in as
-- governed drafts). Same DDL shape the registry deploys/imports.
CREATE OR REPLACE VIEW workspace.norvale_scm.order_performance
WITH METRICS
LANGUAGE YAML
AS $$
version: "0.1"
source: workspace.norvale_scm.customer_orders
dimensions:
  - name: segment
    expr: segment_code
  - name: part
    expr: part_id
  - name: status
    expr: order_status
measures:
  - name: total_ordered_units
    expr: SUM(source.order_qty)
  - name: open_order_units
    expr: SUM(CASE WHEN source.order_status = 'open' THEN source.order_qty ELSE 0 END)
  - name: order_count
    expr: COUNT(source.order_id)
$$;
