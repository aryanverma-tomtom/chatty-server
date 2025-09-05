-- Run these queries in DBeaver to get the complete actual schema
-- Copy and paste ALL results back to me so I can update the AI with real schema info

-- 1. Get all tables in the navsdksilver_amigo schema
SHOW TABLES IN navsdksilver_amigo;

-- 2. For each table found in query 1, run DESCRIBE to get column information
-- Replace TABLE_NAME with each actual table name from query 1 results
-- You'll need to run this for EVERY table that shows up in query 1

DESCRIBE navsdksilver_amigo.mostprobablepathreset;
DESCRIBE navsdksilver_amigo.navigationsession;
DESCRIBE navsdksilver_amigo.trace_reports;
DESCRIBE navsdksilver_amigo.trace_meta;
DESCRIBE navsdksilver_amigo.trace_counts;

-- 3. If there are more tables from query 1, add more DESCRIBE statements like:
-- DESCRIBE navsdksilver_amigo.OTHER_TABLE_NAME;
-- DESCRIBE navsdksilver_amigo.ANOTHER_TABLE_NAME;

-- 4. Get sample data from each table to understand data types better (optional but helpful)
SELECT * FROM navsdksilver_amigo.mostprobablepathreset LIMIT 3;
SELECT * FROM navsdksilver_amigo.navigationsession LIMIT 3;
SELECT * FROM navsdksilver_amigo.trace_reports LIMIT 3;
SELECT * FROM navsdksilver_amigo.trace_meta LIMIT 3;
SELECT * FROM navsdksilver_amigo.trace_counts LIMIT 3;

-- INSTRUCTIONS:
-- 1. Run query 1 first to see all tables
-- 2. For each table name you see, run the corresponding DESCRIBE command
-- 3. Copy ALL results and send them to me
-- 4. If you see tables I didn't include in the DESCRIBE list, add them and run DESCRIBE on those too
