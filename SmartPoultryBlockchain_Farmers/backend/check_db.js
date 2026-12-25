const { Sequelize } = require('sequelize');
require('dotenv').config();

async function check() {
    console.log('RETAILER_DB_NAME:', process.env.RETAILER_DB_NAME || 'smartpoultry_retailer');
    const sequelize = new Sequelize(
        process.env.RETAILER_DB_NAME || 'smartpoultry_retailer',
        process.env.RETAILER_DB_USER || 'root',
        process.env.RETAILER_DB_PASSWORD || '',
        {
            host: process.env.RETAILER_DB_HOST || 'localhost',
            port: process.env.RETAILER_DB_PORT || 3306,
            dialect: 'mysql',
            logging: false
        }
    );

    try {
        const [results] = await sequelize.query("DESCRIBE blockchainidentity");
        console.log('Retailer blockchainidentity columns:', results.map(r => r.Field));
    } catch (e) {
        console.error('Error describing Retailer blockchainidentity:', e.message);
    }

    const kurirSeq = new Sequelize(
        process.env.KURIR_DB_NAME || 'smartpoultry_kurir',
        process.env.KURIR_DB_USER || 'root',
        process.env.KURIR_DB_PASSWORD || '',
        {
            host: process.env.KURIR_DB_HOST || 'localhost',
            port: process.env.KURIR_DB_PORT || 3306,
            dialect: 'mysql',
            logging: false
        }
    );

    try {
        const [results] = await kurirSeq.query("DESCRIBE BlockchainIdentity");
        console.log('Kurir BlockchainIdentity columns:', results.map(r => r.Field));
    } catch (e) {
        console.error('Error describing Kurir BlockchainIdentity:', e.message);
    }

    await sequelize.close();
    await kurirSeq.close();
}

check();
