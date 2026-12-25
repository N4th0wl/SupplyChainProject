const { Sequelize } = require('sequelize');
const bcrypt = require('bcrypt');

async function main() {
    const sequelize = new Sequelize('smartpoultry_peternakan', 'root', '', { host: 'localhost', dialect: 'mysql', logging: false });

    console.log('Updating admin password to admin123...');
    try {
        const hash = await bcrypt.hash('admin123', 10);
        const [result] = await sequelize.query('UPDATE Login SET Password = :hash WHERE Email = "admin@peternakan.id"', {
            replacements: { hash }
        });
        console.log('Update result:', result);
    } catch (e) {
        console.log(e.message);
    }

    await sequelize.close();
}

main().catch(console.error);
