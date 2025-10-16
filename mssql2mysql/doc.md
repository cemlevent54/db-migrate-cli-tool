## Project Usage Guide (MSSQL → MySQL and MySQL ↔ MySQL Tools)

This document explains what each command script in the project does and how to use it. For each command, you will find the purpose, usage, and example invocations. Before running commands, ensure your `.env` variables are set correctly.

### Environment and Setup
- **Requirements**: Node.js 18+, npm
- **Install**:
```bash
npm install
```
### **Environment Variables** (expected in `.env`):
```bash
# MSSQL Database Configuration
MSSQL_SERVER=localhost
MSSQL_PORT=1433
MSSQL_DATABASE=
MSSQL_USER=sa
MSSQL_PASSWORD=
MSSQL_ENCRYPT=true
MSSQL_TRUST_SERVER_CERTIFICATE=true

# MySQL Database Configuration
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_DATABASE=
MYSQL_USER=
MYSQL_PASSWORD=

# Destination MySQL Database
DEST_MYSQL_HOST=
DEST_MYSQL_PORT=
DEST_MYSQL_DATABASE=
DEST_MYSQL_USER=
DEST_MYSQL_PASSWORD=

# SSH
SSH_HOST=
SSH_PORT=32
SSH_USER=
SSH_PASSWORD=

# Server Configuration
PORT=3000
```

## Commands and Scripts

### `index.js` — Simple HTTP server and DB status
- **Purpose**: Exposes MSSQL and MySQL status as JSON via an HTTP endpoint.
- **Usage**: Ensure `PORT` is defined.
```bash
node index.js
```

### `dbinfo.js` — Database info and table-name comparison
- **Purpose**: Lists MSSQL and MySQL connection states, table counts, and table-name differences across DBs.
```bash
npm run dbinfo
# Example: npm run dbinfo
```

### `tables.js` — List tables (MSSQL and MySQL)
- **Purpose**: Lists tables from both databases; optional search.
```bash
npm run tables                # all tables
npm run tables user           # tables whose name contains "user"
# Example: npm run tables user
```

### `compare.js` — MSSQL ↔ MySQL row-count comparison
- **Purpose**: Compares row counts of common tables; supports single table or all.
```bash
npm run compare               # all common tables
npm run compare Products      # single table
# Example: npm run compare Products
```

### `migrate.js` — MSSQL → MySQL data migration (single table)
- **Purpose**: Migrates one table from MSSQL to MySQL. Target table must exist.
```bash
npm run migrate <MSSQL_table> <MySQL_table>
# Example: npm run migrate Products products
```

### `transferdatas.js` — Source MySQL → Destination MySQL (single table, can auto-create)
- **Purpose**: Transfers one table from Source MySQL to Destination MySQL. If the target table is missing, creates it from source structure.
```bash
npm run transferdataandtables <source_table> <destination_table>
# Example: npm run transferdataandtables products products_copy
```

### `transfertableswitharray.js` — Batch Source → Destination transfer (array or JSON)
- **Purpose**: Transfers multiple tables in bulk. If a destination table is missing, it is auto-created; if it already exists, process halts for safety.
```bash
npm run transfertableswitharray                  # uses mappings inside the script
npm run transfertableswitharray ./tables.json    # uses mappings from JSON
# JSON formats: [{"source":"tbl_src","destination":"tbl_dst"}] or [["tbl_src","tbl_dst"]]
# Example: npm run transfertableswitharray ./tables.json
```

### `checksourceanddestination.js` — Source vs Destination MySQL row-count comparison
- **Purpose**: Compares row counts between two MySQL databases by matching table names.
```bash
npm run checksourceanddestination          # all tables
npm run checksourceanddestination users    # single table
# Example: npm run checksourceanddestination users
```

### `checkSourceandDestinationTableInformations.js` — Compare two MySQL tables (structure + row counts)
- **Purpose**: For a source and destination table, checks existence, row counts, and type/nullable differences. Destination supports automatic SSH tunnel.
```bash
npm run checksourceanddes <source_table> <destination_table>
# Example: npm run checksourceanddes users users_new
```

### `destinationselectstar.js` — SELECT * preview on Destination MySQL
- **Purpose**: Fetches and prints a limited number of rows from a destination table.
```bash
npm run selectstar <destination_table> [limit]
# Example: npm run selectstar users 50
```

### `destinationTruncate.js` — Truncate a Destination MySQL table
- **Purpose**: Empties a table in Destination MySQL.
```bash
npm run destinationtruncate <destination_table>
# Example: npm run destinationtruncate users
```

### `truncate.js` — Truncate Source MySQL table(s) with confirmation
- **Purpose**: Deletes rows (DELETE) from all or specific tables in Source MySQL. Asks for interactive confirmation.
```bash
npm run truncate                 # lists all tables and truncates after confirmation
npm run truncate users logs      # truncates specific tables (with confirmation)
# Example: npm run truncate users logs
```

### `connectDestination.js` — Destination MySQL connection and SSH tunnel test
- **Purpose**: Connects to Destination MySQL (over SSH tunnel if configured), runs test queries, and prints summaries.
```bash
npm run testdestination
# Example: npm run testdestination
```

### `checkindexinmssql.js` — MSSQL indexes, PK, FK, and triggers overview
- **Purpose**: Lists index/PK/FK/trigger info for MSSQL tables; supports single table or all.
```bash
npm run checkindexinmssql            # all tables
npm run checkindexinmssql Products   # single table
# Example: npm run checkindexinmssql Products
```

### `detailedtableanalysis.js` — Detailed MSSQL table analysis
- **Purpose**: Produces stats and details for columns, PK, FK, indexes, and triggers on MSSQL.
```bash
npm run detailedtableanalysis           # summary for all tables
npm run detailedtableanalysis Products  # details for a single table
# Example: npm run detailedtableanalysis Products
```

### `checkpkandfk.js` — MSSQL PK/FK analysis (stats and details)
- **Purpose**: Reports Primary Key and Foreign Key analysis, including disabled/untrusted FKs and relationships.
```bash
npm run checkpkandfk             # all tables
npm run checkpkandfk Products    # single table
# Example: npm run checkpkandfk Products
```

### `checkoriginalsourceanddestination.js` — MSSQL table ↔ Destination MySQL table row-count comparison
- **Purpose**: Compares an MSSQL table with the same-named (lowercased) Destination MySQL table. Supports single or all tables.
```bash
npm run checkoriginalanddes              # all tables (script name may differ in package.json)
npm run checkoriginalanddes Products     # single table
# Example: npm run checkoriginalanddes Products
```

### Schema/Data Type Fix Commands (on Destination or Source)

#### `altervarchar.js` — Source MySQL: VARCHAR(0) → VARCHAR(255)
- **Purpose**: Updates columns defined as VARCHAR(0) to VARCHAR(255) in the given table.
```bash
npm run altervarchar <table>
# Example: npm run altervarchar products
```

#### `altervarcharmax.js` — Source MySQL: VARCHAR(0) → TEXT (MAX) (multiple tables)
- **Purpose**: Converts all VARCHAR(0) columns to TEXT across one or more tables.
```bash
npm run altervarcharmax <table1> [table2] [...]
# Example: npm run altervarcharmax products users
```

#### `altervarcharn.js` — Source MySQL: bulk/specific VARCHAR(n) update
- **Purpose**: Updates selected or all VARCHAR columns in a table to the specified length.
```bash
npm run altervarcharn <n> <table> [col1] [col2] [...]
# Example: npm run altervarcharn 500 products Description ShortDescription
```

#### `alterlongtext.js` — Source MySQL: TEXT → LONGTEXT
- **Purpose**: Converts TEXT columns (or specified columns) to LONGTEXT.
```bash
npm run alterlongtext <table> [col1] [col2] [...]
# Example: npm run alterlongtext products Description
```

#### `altertext.js` — Source MySQL: LONGTEXT → TEXT
- **Purpose**: Converts LONGTEXT columns (or specified columns) to TEXT.
```bash
npm run altertext <table> [col1] [col2] [...]
# Example: npm run altertext products Description
```

#### `destinationaltervarcharmax.js` — Destination MySQL: VARCHAR(0) → TEXT (MAX)
- **Purpose**: Converts VARCHAR(0) columns to TEXT across one or more destination tables.
```bash
npm run destinationaltervarcharmax <table1> [table2] [...]
# Example: npm run destinationaltervarcharmax products users
```

#### `destinationaltervarcharn.js` — Destination MySQL: update VARCHAR(n)
- **Purpose**: Updates selected or all VARCHAR columns in a destination table to the specified length.
```bash
npm run destinationaltervarcharn <n> <table> [col1] [col2] [...]
# Example: npm run destinationaltervarcharn 255 users UserName
```

### `addpk.js` — Add PK on Destination MySQL (based on MSSQL PK definition)
- **Purpose**: Adds PRIMARY KEYs on destination tables that have PKs in MSSQL. Supports single table or all.
```bash
# Add PKs for all tables
npm run addpk

# Add PK for a specific table
npm run addpk <table>
# Example: npm run addpk products
```


## Notes and Tips
- If connecting to Destination via SSH, set the relevant `SSH_*` environment variables.
- Table names: MSSQL is case-insensitive; destination MySQL tables are usually lowercased. Examples reflect this.
- For large data transfers, `transfertableswitharray.js` is more efficient and verbose; it prints approximate data size and progress.
- To resolve type mismatches, first run schema-fix commands (`alter*`), then try migration/transfer.


