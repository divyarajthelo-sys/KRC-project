const mysql = require("mysql2");

const CONNECT_TIMEOUT_MS = 5000;

function buildPoolConfig() {
    const rawUrl = process.env.DATABASE_URL || process.env.MYSQL_URL;

    if (rawUrl) {
        try {
            const parsed = new URL(rawUrl);
            const sslMode = parsed.searchParams.get("ssl-mode") || parsed.searchParams.get("sslmode");
            const needsSsl =
                process.env.DB_SSL === "true" ||
                (sslMode && sslMode.toUpperCase() !== "DISABLED");

            return {
                host: parsed.hostname,
                port: Number(parsed.port) || 3306,
                user: decodeURIComponent(parsed.username),
                password: decodeURIComponent(parsed.password),
                database: parsed.pathname.replace(/^\//, "") || process.env.DB_NAME || "krc_documents",
                waitForConnections: true,
                connectionLimit: 10,
                queueLimit: 0,
                connectTimeout: CONNECT_TIMEOUT_MS,
                ssl: needsSsl ? { rejectUnauthorized: false } : undefined
            };
        } catch (err) {
            console.warn("Failed to parse DATABASE_URL, passing raw URL:", err.message);
            return rawUrl;
        }
    }

    return {
        host: process.env.DB_HOST || "127.0.0.1",
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        database: process.env.DB_NAME || "krc_documents",
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        connectTimeout: CONNECT_TIMEOUT_MS,
        ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined
    };
}

const db = mysql.createPool(buildPoolConfig());

let schemaReadyPromise = null;

/*
    Ensure the tables and seed colleges exist when
    pointing at a fresh cloud MySQL database so
    deployments don't fail if schema.sql wasn't
    executed manually beforehand.
*/
function ensureSchema(collegesMap) {
    if (schemaReadyPromise) {
        return schemaReadyPromise;
    }

    const promise = db.promise();

    schemaReadyPromise = (async () => {
        await promise.query(`
            CREATE TABLE IF NOT EXISTS colleges (
                id INT PRIMARY KEY,
                college_name VARCHAR(255) NOT NULL,
                college_address VARCHAR(500) NOT NULL
            )
        `);

        await promise.query(`
            CREATE TABLE IF NOT EXISTS applications (
                id INT AUTO_INCREMENT PRIMARY KEY,
                college_id INT NOT NULL,
                title VARCHAR(500) NOT NULL,
                applicant_name VARCHAR(255) NOT NULL,
                applicant_address VARCHAR(500) NOT NULL,
                date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (college_id) REFERENCES colleges(id)
            )
        `);

        await promise.query(`
            CREATE TABLE IF NOT EXISTS inventors (
                id INT AUTO_INCREMENT PRIMARY KEY,
                application_id INT NOT NULL,
                inventor_number INT NOT NULL,
                inventor_name VARCHAR(255) NOT NULL,
                inventor_address VARCHAR(500) NOT NULL,
                FOREIGN KEY (application_id) REFERENCES applications(id)
            )
        `);

        if (collegesMap) {
            const rows = Object.entries(collegesMap).map(([id, c]) => [
                Number(id),
                c.name,
                c.address
            ]);

            if (rows.length > 0) {
                await promise.query(
                    `
                    INSERT INTO colleges (id, college_name, college_address)
                    VALUES ?
                    ON DUPLICATE KEY UPDATE
                        college_name = VALUES(college_name),
                        college_address = VALUES(college_address)
                    `,
                    [rows]
                );
            }
        }
    })().catch((err) => {
        schemaReadyPromise = null;
        throw err;
    });

    return schemaReadyPromise;
}

db.query("SELECT 1", (err) => {
    if (err) {
        console.error("MySQL connection failed:", err.message);
        return;
    }

    console.log("MySQL connected successfully");
});

db.ensureSchema = ensureSchema;

module.exports = db;