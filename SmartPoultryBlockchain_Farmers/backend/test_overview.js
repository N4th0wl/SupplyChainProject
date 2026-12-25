const { BlockchainIdentity, Peternakan, Cycle, LedgerPeternakan, Kandang, DOC } = require('./models');
const crossChain = require('./config/crossChainDatabase');
const { sequelize } = require('./models');

async function main() {
    console.log('Running unified-overview backend logic locally...');
    
    try {
        // 1. Peternakan chains (local)
        const allPeternakanChains = await BlockchainIdentity.findAll({
            include: [
                { model: Peternakan },
                { model: Cycle }
            ],
            order: [['CreatedAt', 'DESC']]
        });

        console.log('Successfully queried Peternakan chains. Count:', allPeternakanChains.length);

        const peternakanChains = await Promise.all(allPeternakanChains.map(async (chain) => {
            const actualBlockCount = await LedgerPeternakan.count({
                where: { KodePeternakan: chain.KodePeternakan, KodeCycle: chain.KodeCycle }
            });

            let kandangInfo = null;
            const kandang = await Kandang.findOne({ where: { KodeCycle: chain.KodeCycle } });
            if (kandang) {
                const doc = await DOC.findOne({ where: { KodeKandang: kandang.KodeKandang } });
                kandangInfo = {
                    kodeKandang: kandang.KodeKandang,
                    brandDOC: doc?.BrandDOC || null,
                    tipeAyam: doc?.TipeAyam || null
                };
            }

            return {
                nodeType: 'NODE_PETERNAKAN',
                nodeLabel: '🏗️ Peternakan',
                nodeColor: '#10b981',
                KodeIdentity: chain.KodeIdentity,
                KodePeternakan: chain.KodePeternakan,
                NamaPeternakan: chain.Peternakan?.NamaPeternakan || '-',
                KodeCycle: chain.KodeCycle,
                GenesisHash: chain.GenesisHash,
                LatestBlockHash: chain.LatestBlockHash,
                TotalBlocks: chain.TotalBlocks,
                ActualBlockCount: actualBlockCount,
                StatusChain: chain.StatusChain,
                CreatedAt: chain.CreatedAt,
                CompletedAt: chain.CompletedAt,
                TanggalMulai: chain.Cycle?.TanggalMulai,
                DurasiCycle: chain.Cycle?.DurasiCycle,
                KodeKandang: kandangInfo?.kodeKandang || null,
                BrandDOC: kandangInfo?.brandDOC || null,
                TipeAyam: kandangInfo?.tipeAyam || null,
            };
        }));

        console.log('Processed Peternakan chains:', peternakanChains.length);

        // 2. Kurir chains (cross-DB)
        let kurirChains = [];
        let kurirConnected = false;
        try {
            kurirConnected = await crossChain.testKurirConnection();
            console.log('Kurir connected:', kurirConnected);
            if (kurirConnected) {
                const rawKurirChains = await crossChain.getAllKurirChains();
                console.log('Successfully queried Kurir chains. Count:', rawKurirChains.length);
                kurirChains = rawKurirChains.map(c => ({
                    nodeType: 'NODE_KURIR',
                    nodeLabel: c.TipePengiriman === 'PROCESSOR_TO_RETAILER' ? '🚛 Kurir (Leg 2)' : '🚛 Kurir (Leg 1)',
                    nodeColor: '#f59e0b',
                    KodeIdentity: c.KodeIdentity,
                    KodePengiriman: c.KodePengiriman,
                    NamaPerusahaan: c.NamaPerusahaan,
                    AsalPengirim: c.AsalPengirim,
                    TujuanPenerima: c.TujuanPenerima,
                    TipePengiriman: c.TipePengiriman,
                    GenesisHash: c.GenesisHash,
                    LatestBlockHash: c.LatestBlockHash,
                    TotalBlocks: c.TotalBlocks,
                    ActualBlockCount: c.ActualBlockCount,
                    StatusChain: c.StatusChain,
                    CreatedAt: c.CreatedAt,
                    CompletedAt: c.CompletedAt,
                    UpstreamCycleId: c.UpstreamCycleId,
                    UpstreamChainHash: c.UpstreamChainHash,
                }));
            }
        } catch (e) {
            console.error('Error querying Kurir:', e.message);
        }

        // 3. Processor chains (cross-DB)
        let processorChains = [];
        let processorConnected = false;
        try {
            processorConnected = await crossChain.testProcessorConnection();
            console.log('Processor connected:', processorConnected);
            if (processorConnected) {
                const rawProcessorChains = await crossChain.getAllProcessorChains();
                console.log('Successfully queried Processor chains. Count:', rawProcessorChains.length);
                processorChains = rawProcessorChains.map(c => ({
                    nodeType: 'NODE_PROCESSOR',
                    nodeLabel: '🏭 Processor',
                    nodeColor: '#8b5cf6',
                    KodeIdentity: c.KodeIdentity,
                    IdIdentity: c.IdIdentity,
                    KodeOrder: c.KodeOrder,
                    NamaPeternakan: c.NamaPeternakan,
                    JenisAyam: c.JenisAyam,
                    GenesisHash: c.GenesisHash,
                    LatestBlockHash: c.LatestBlockHash,
                    TotalBlocks: c.TotalBlocks,
                    ActualBlockCount: c.ActualBlockCount,
                    StatusChain: c.StatusChain,
                    CreatedAt: c.CreatedAt,
                    CompletedAt: c.CompletedAt,
                }));
            }
        } catch (e) {
            console.error('Error querying Processor:', e.message);
        }

        // 4. Retailer chains (cross-DB)
        let retailerChains = [];
        let retailerConnected = false;
        try {
            retailerConnected = await crossChain.testRetailerConnection();
            console.log('Retailer connected:', retailerConnected);
            if (retailerConnected) {
                const rawRetailerChains = await crossChain.getAllRetailerChains();
                console.log('Successfully queried Retailer chains. Count:', rawRetailerChains.length);
                retailerChains = rawRetailerChains.map(c => ({
                    nodeType: 'NODE_RETAILER',
                    nodeLabel: '🏪 Retailer',
                    nodeColor: '#ec4899',
                    KodeIdentity: c.KodeIdentity,
                    IdIdentity: c.IdIdentity,
                    KodeOrder: c.KodeOrder,
                    NamaProcessor: c.NamaProcessor,
                    NamaProduk: c.NamaProduk,
                    NamaRetailer: c.NamaRetailer,
                    AlamatRetailer: c.AlamatRetailer,
                    KodePengirimanKurir: c.KodePengirimanKurir,
                    GenesisHash: c.GenesisHash,
                    LatestBlockHash: c.LatestBlockHash,
                    TotalBlocks: c.TotalBlocks,
                    ActualBlockCount: c.ActualBlockCount,
                    StatusChain: c.StatusChain,
                    CreatedAt: c.CreatedAt,
                    CompletedAt: c.CompletedAt,
                }));
            }
        } catch (e) {
            console.error('Error querying Retailer:', e.message);
        }

        let allChains = [...peternakanChains, ...kurirChains, ...processorChains, ...retailerChains];
        console.log('Total aggregated chains:', allChains.length);
    } catch (err) {
        console.error('FAILED with error:', err);
    }

    await sequelize.close();
}

main().catch(console.error);
