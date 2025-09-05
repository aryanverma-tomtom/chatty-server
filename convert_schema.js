const fs = require('fs');
const path = require('path');

// Read the db-schema.txt file
const schemaContent = fs.readFileSync(path.join(__dirname, 'db-schema.txt'), 'utf8');

// Parse the schema content
function parseSchema(content) {
  const lines = content.split('\n');
  const tables = [];
  let currentTable = null;
  let inColumns = false;
  let inPartitionInfo = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    
    // Skip empty lines
    if (!line) continue;
    
    // Check if this is a table name (no | characters and not starting with #)
    if (!line.includes('|') && !line.startsWith('#') && line.length > 0 && !inColumns) {
      // Save previous table if exists
      if (currentTable) {
        tables.push(currentTable);
      }
      
      // Start new table
      currentTable = {
        name: line,
        columns: []
      };
      inColumns = false;
      inPartitionInfo = false;
      continue;
    }
    
    // Check for column headers (contains col_name|data_type|comment)
    if (line.includes('col_name') && line.includes('data_type') && line.includes('comment')) {
      inColumns = true;
      continue;
    }
    
    // Check for partition information
    if (line.includes('# Partition Information')) {
      inPartitionInfo = true;
      continue;
    }
    
    // Skip separator lines
    if (line.includes('---') || line.includes('+++')) {
      continue;
    }
    
    // Parse column data
    if (inColumns && line.includes('|') && currentTable) {
      const parts = line.split('|').map(p => p.trim());
      if (parts.length >= 2 && parts[0] && parts[1]) {
        const columnName = parts[0];
        const dataType = parts[1];
        
        // Skip partition info columns if they're duplicates
        if (inPartitionInfo && currentTable.columns.some(col => col.name === columnName)) {
          continue;
        }
        
        // Skip comment headers
        if (columnName === '# col_name' || columnName.startsWith('#')) {
          continue;
        }
        
        currentTable.columns.push({
          name: columnName,
          type: dataType
        });
      }
    }
  }
  
  // Add the last table
  if (currentTable) {
    tables.push(currentTable);
  }
  
  return tables;
}

// Generate TypeScript format
function generateTypeScript(tables) {
  let output = `/**
 * Get complete database schema from the actual navsdksilver_amigo database
 * This includes all ${tables.length} tables with their exact column definitions from db-schema.txt
 */
export async function getDatabaseSchema(): Promise<DatabaseSchema> {
  const tables: TableInfo[] = [\n`;

  tables.forEach((table, tableIndex) => {
    // Generate table description based on name
    const description = generateTableDescription(table.name);
    
    output += `    {\n`;
    output += `      name: "${table.name}",\n`;
    output += `      schema: DATABRICKS_CONFIG.schema,\n`;
    output += `      description: "${description}",\n`;
    output += `      columns: [\n`;
    
    table.columns.forEach((column, colIndex) => {
      const isLast = colIndex === table.columns.length - 1;
      const partitionNote = (column.name === 'TraceDate' || column.name === 'Report_Date') ? ', description: "Partition key"' : '';
      
      output += `        { name: "${column.name}", type: "${column.type}", nullable: true${partitionNote} }${isLast ? '' : ','}\n`;
    });
    
    const isLastTable = tableIndex === tables.length - 1;
    output += `      ]\n`;
    output += `    }${isLastTable ? '' : ','}\n`;
  });

  output += `  ]\n\n`;
  output += `  console.log(\`Complete schema loaded: \${tables.length} tables defined from real database\`)\n`;
  output += `  return { tables }\n`;
  output += `}\n`;

  return output;
}

// Generate meaningful descriptions for tables
function generateTableDescription(tableName) {
  const descriptions = {
    'announcementcollision': 'Announcement collision events with GPS coordinates and announcement details',
    'autocompleteapicall': 'Autocomplete API call events with response details',
    'batterystatus': 'Battery status information for electric vehicles',
    'chargingstatus': 'Charging status and predictions for electric vehicles',
    'connectivitystatechange': 'Connectivity state changes and connection types',
    'datametricsbundle': 'Comprehensive data metrics including cache, download, upload, and corruption metrics',
    'datametricsbundle_cacherequestmetrics': 'Flattened cache request metrics from data metrics bundle',
    'datametricsbundle_summarycacherequestmetrics': 'Flattened summary cache request metrics from data metrics bundle',
    'datametricsbundle_summarydownloadmetrics': 'Flattened summary download metrics from data metrics bundle',
    'datastore': 'Data store events and configuration information',
    'datastore_test': 'Test version of data store events',
    'decodedhazard': 'Decoded hazard information with OpenLR location references',
    'deviceperformance': 'Device performance metrics including CPU usage and frame render times',
    'evenumerationapicall': 'EV enumeration API call events',
    'evpoidetailsapicall': 'EV POI details API call events',
    'evsearchapicall': 'EV search API call events with filter and preference details',
    'failedtrafficapicall': 'Failed traffic API call events with failure reasons',
    'horizontraffic': 'Horizon traffic information and conditions',
    'hybridnavigation': 'Hybrid navigation events and fallback reasons',
    'lanelevelguidancesessionend': 'Lane level guidance session end events with coverage bounds',
    'lanelevelguidancestats': 'Lane level guidance statistics and failed scenarios',
    'lanelevelvisualizationsessionstats': 'Lane level visualization session statistics with state changes',
    'maploaded': 'Map loading events with timing and configuration details',
    'mapmatchjump': 'Map match jump events with road properties and matching results',
    'mapstyleloaded': 'Map style loading events with style details',
    'mostprobablepathreset': 'Most Probable Path Reset events with GPS coordinates and reset reasons',
    'mqttconnectivityfailure': 'MQTT connectivity failure events with failure details',
    'mqttconnectivitytimetoconnect': 'MQTT connectivity time to connect measurements',
    'navigationsession': 'Navigation session events with GPS coordinates and event types',
    'navsdkapicall': 'Navigation SDK API calls with detailed request information',
    'navsdksettings': 'Navigation SDK settings and preferences',
    'parkingprobabilityapicall': 'Parking probability API call events',
    'poidetailsapicall': 'POI details API call events',
    'reversegeocoderapicall': 'Reverse geocoder API call events',
    'route': 'Route information with waypoints, guidance, and EV charging details',
    'routemerging': 'Route merging events and results',
    'routemerging_singlelayer': 'Single layer route merging events (flattened structure)',
    'routeplanningresult': 'Route planning results with itinerary and success/failure details',
    'safetylocation': 'Safety location information with OpenLR decoding',
    'searchapicall': 'Search API call events with filters and parameters',
    'searchrequest': 'Search request events',
    'tilegapsstate': 'Tile gaps state and resolution metrics',
    'trace_counts': 'Aggregated counts of different API events per trace and date',
    'trace_meta': 'Comprehensive trace metadata including device, vehicle, and geographic information',
    'trace_reports': 'Trace reports with GPS coordinates and timing information',
    'trafficdatarequest': 'Traffic data request events with size and timing information',
    'trafficstartuptimes': 'Traffic startup time measurements',
    'trafficupdateprocessedsummary': 'Traffic update processing summary with event counts',
    'tripplanningresult': 'Trip planning results with calculation details',
    'updateregioninstalled': 'Update region installation events',
    'updateregionskipped': 'Update region skipped events with reasons',
    'vehicle': 'Vehicle information including specifications and capabilities',
    'vehiclebrandlistapicall': 'Vehicle brand list API call events',
    'vehiclemodellistapicall': 'Vehicle model list API call events',
    'vehiclevariantmetadatabyidapicall': 'Vehicle variant metadata by ID API call events',
    'vehiclevariantmetadatalistapicall': 'Vehicle variant metadata list API call events',
    'virtualhorizonavailability': 'Virtual horizon availability state changes'
  };
  
  return descriptions[tableName] || `${tableName} table data`;
}

// Main execution
console.log('Converting db-schema.txt to TypeScript format...');

try {
  const tables = parseSchema(schemaContent);
  console.log(`Parsed ${tables.length} tables from schema file`);
  
  const typeScriptCode = generateTypeScript(tables);
  
  // Write to output file
  fs.writeFileSync(path.join(__dirname, 'generated_schema.ts'), typeScriptCode);
  
  console.log('Generated TypeScript code written to generated_schema.ts');
  console.log('\nFirst few tables found:');
  tables.slice(0, 5).forEach(table => {
    console.log(`- ${table.name} (${table.columns.length} columns)`);
  });
  
} catch (error) {
  console.error('Error processing schema:', error);
}
