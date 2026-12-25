const { Sequelize } = require('sequelize');

async function main() {
    const sequelize = new Sequelize('smartpoultry_peternakan', 'root', '', { host: 'localhost', dialect: 'mysql', logging: false });

    console.log('\n--- Peternakan Login table users ---');
    try {
        const [rows] = await sequelize.query('SELECT * FROM Login');
        console.log(rows);
    } catch (e) {
        console.log(e.message);
    }

    await sequelize.close();
}

main().catch(console.error);
