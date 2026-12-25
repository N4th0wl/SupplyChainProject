-- phpMyAdmin SQL Dump
-- version 5.2.2
-- https://www.phpmyadmin.net/
--
-- Host: localhost:3306
-- Generation Time: Apr 05, 2026 at 02:24 AM
-- Server version: 8.4.3
-- PHP Version: 8.3.30

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

CREATE DATABASE IF NOT EXISTS smartpoultry_peternakan;
USE smartpoultry_peternakan;


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `smartpoultry_peternakan`
--

-- --------------------------------------------------------

--
-- Table structure for table `blockchainidentity`
--

CREATE TABLE `blockchainidentity` (
  `IdIdentity` int NOT NULL,
  `KodeIdentity` varchar(25) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `KodeCycle` int NOT NULL,
  `GenesisHash` varchar(64) NOT NULL,
  `LatestBlockHash` varchar(64) DEFAULT NULL,
  `TotalBlocks` int DEFAULT '1',
  `StatusChain` enum('ACTIVE','COMPLETED','FAILED','TRANSFERRED') NOT NULL DEFAULT 'ACTIVE',
  `EvmNetwork` varchar(50) DEFAULT NULL,
  `EvmContractAddress` varchar(42) DEFAULT NULL,
  `CreatedAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `UpdatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `CompletedAt` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `blockchainidentity`
--

INSERT INTO `blockchainidentity` (`IdIdentity`, `KodeIdentity`, `KodePeternakan`, `KodeCycle`, `GenesisHash`, `LatestBlockHash`, `TotalBlocks`, `StatusChain`, `CreatedAt`, `CompletedAt`) VALUES
(1, 'CHAIN-000001', 2, 1, '5a9390ad89c5d264beb75c9310684c3496b3dc5eddb11d1da9ff4a3520e41c56', 'e19d8a866445340a03e61d22cfd60fdad51de254e39e1f52c5f44f75de896c84', 3, 'ACTIVE', '2026-03-31 12:19:36', NULL);

-- --------------------------------------------------------

--
-- Table structure for table `codecounter`
--

CREATE TABLE `codecounter` (
  `EntityName` varchar(50) NOT NULL,
  `LastCounter` int NOT NULL DEFAULT '0'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `codecounter`
--

INSERT INTO `codecounter` (`EntityName`, `LastCounter`) VALUES
('DetailNotaPenerimaan', 3),
('DetailOrder', 3),
('DOC', 1),
('Kandang', 1),
('NotaPenerimaan', 1),
('NotaPengiriman', 0),
('Orders', 1),
('Panen', 0),
('PemakaianFeed', 0),
('PemakaianObat', 0),
('PemakaianPerlengkapan', 0),
('Pengiriman', 0),
('PengukuranAyam', 0),
('Performance', 0),
('Perlengkapan', 2),
('Staf', 1),
('StatusKandang', 1),
('StatusKematian', 0),
('Supplier', 1),
('TimKerja', 1),
('Warehouse', 0);

-- --------------------------------------------------------

--
-- Table structure for table `cycle`
--

CREATE TABLE `cycle` (
  `KodeCycle` int NOT NULL,
  `TanggalMulai` date NOT NULL,
  `DurasiCycle` int NOT NULL,
  `SisaHariPanen` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `cycle`
--

INSERT INTO `cycle` (`KodeCycle`, `TanggalMulai`, `DurasiCycle`, `SisaHariPanen`) VALUES
(1, '2026-03-31', 25, 25);

-- --------------------------------------------------------

--
-- Table structure for table `detailfeed`
--

CREATE TABLE `detailfeed` (
  `KodeDetailFeed` int NOT NULL,
  `KodePemakaianFeed` char(13) NOT NULL,
  `KodePerlengkapan` char(13) NOT NULL,
  `JumlahPakan` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `detailnotapenerimaan`
--

CREATE TABLE `detailnotapenerimaan` (
  `KodeDetailNota` char(13) NOT NULL,
  `KodePenerimaan` char(13) NOT NULL,
  `JenisBarang` enum('DOC','PERLENGKAPAN') NOT NULL,
  `NamaBarang` varchar(100) NOT NULL,
  `Jumlah` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `detailnotapenerimaan`
--

INSERT INTO `detailnotapenerimaan` (`KodeDetailNota`, `KodePenerimaan`, `JenisBarang`, `NamaBarang`, `Jumlah`) VALUES
('DNP-000000001', 'NPR-000000001', 'DOC', 'Ayam Broiler', 100),
('DNP-000000002', 'NPR-000000001', 'PERLENGKAPAN', 'Pakan Starter', 10),
('DNP-000000003', 'NPR-000000001', 'PERLENGKAPAN', 'Obat Ayam', 10);

-- --------------------------------------------------------

--
-- Table structure for table `detailorder`
--

CREATE TABLE `detailorder` (
  `KodeDetailOrder` char(13) NOT NULL,
  `KodeOrder` char(13) NOT NULL,
  `JenisBarang` enum('DOC','PERLENGKAPAN') NOT NULL,
  `NamaBarang` varchar(255) DEFAULT NULL,
  `JumlahBarang` int NOT NULL,
  `HargaSatuan` decimal(12,2) NOT NULL,
  `Subtotal` decimal(15,2) GENERATED ALWAYS AS ((`JumlahBarang` * `HargaSatuan`)) STORED
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `detailorder`
--

INSERT INTO `detailorder` (`KodeDetailOrder`, `KodeOrder`, `JenisBarang`, `NamaBarang`, `JumlahBarang`, `HargaSatuan`) VALUES
('DOR-000000001', 'ORD-000000001', 'DOC', 'Ayam Broiler', 100, 1000.00),
('DOR-000000002', 'ORD-000000001', 'PERLENGKAPAN', 'Pakan Starter', 10, 12000.00),
('DOR-000000003', 'ORD-000000001', 'PERLENGKAPAN', 'Obat Ayam', 10, 14997.00);

-- --------------------------------------------------------

--
-- Table structure for table `doc`
--

CREATE TABLE `doc` (
  `KodeDOC` char(13) NOT NULL,
  `KodePenerimaan` char(13) NOT NULL,
  `KodeKandang` char(13) DEFAULT NULL,
  `BrandDOC` varchar(55) DEFAULT NULL,
  `TipeAyam` varchar(55) DEFAULT NULL,
  `TanggalMasukKandang` date DEFAULT NULL,
  `JumlahDipesan` int NOT NULL,
  `JumlahDiterima` int NOT NULL,
  `JumlahMatiPraKandang` int DEFAULT '0',
  `KondisiAwal` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `doc`
--

INSERT INTO `doc` (`KodeDOC`, `KodePenerimaan`, `KodeKandang`, `BrandDOC`, `TipeAyam`, `TanggalMasukKandang`, `JumlahDipesan`, `JumlahDiterima`, `JumlahMatiPraKandang`, `KondisiAwal`) VALUES
('DOC-000000001', 'NPR-000000001', 'KDG-000000001', 'Ayam Broiler', 'Broiler', '2026-03-31', 100, 100, 0, 'BAIK');

-- --------------------------------------------------------

--
-- Table structure for table `kandang`
--

CREATE TABLE `kandang` (
  `KodeKandang` char(13) NOT NULL,
  `KodeCycle` int NOT NULL,
  `KodePeternakan` int NOT NULL,
  `KodeTim` char(13) NOT NULL,
  `PanjangKandang` float DEFAULT NULL,
  `LebarKandang` float DEFAULT NULL,
  `LuasKandang` float GENERATED ALWAYS AS ((COALESCE(`PanjangKandang`,0) * COALESCE(`LebarKandang`,0))) STORED,
  `LantaiKandang` varchar(20) DEFAULT NULL,
  `Kepadatan` float DEFAULT NULL,
  `SuhuKandang` float DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `kandang`
--

INSERT INTO `kandang` (`KodeKandang`, `KodeCycle`, `KodePeternakan`, `KodeTim`, `PanjangKandang`, `LebarKandang`, `LantaiKandang`, `Kepadatan`, `SuhuKandang`) VALUES
('KDG-000000001', 1, 2, 'TIM-000000001', 10, 10, 'Sekam', 1, 30);

-- --------------------------------------------------------

--
-- Table structure for table `ledger_peternakan`
--

CREATE TABLE `ledger_peternakan` (
  `IdBlock` int NOT NULL,
  `KodeBlock` varchar(25) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `KodeCycle` int DEFAULT NULL,
  `KodeKandang` char(13) DEFAULT NULL,
  `TipeBlock` enum('GENESIS','KANDANG_AKTIF','DOC_MASUK','LAPORAN_MORTALITY','PEMAKAIAN_OBAT','PANEN','PANEN_DINI','GAGAL_PANEN','TRANSFER_PROCESSOR') NOT NULL,
  `BlockIndex` int NOT NULL DEFAULT '0',
  `PreviousHash` varchar(64) NOT NULL,
  `CurrentHash` varchar(64) NOT NULL,
  `DataPayload` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `Nonce` int DEFAULT '0',
  `PayloadHash` char(64) DEFAULT NULL,
  `EvmTxHash` varchar(66) DEFAULT NULL,
  `EvmBlockNumber` bigint unsigned DEFAULT NULL,
  `EvmNetwork` varchar(50) DEFAULT NULL,
  `EvmContractAddress` varchar(42) DEFAULT NULL,
  `EvmStatus` enum('PENDING','ANCHORED','OFFCHAIN_FALLBACK','FAILED') NOT NULL DEFAULT 'PENDING',
  `AnchoredAt` datetime DEFAULT NULL,
  `StatusBlock` enum('VALIDATED','REJECTED') NOT NULL DEFAULT 'VALIDATED',
  `CreatedAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `ValidatedAt` datetime DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `ledger_peternakan`
--

INSERT INTO `ledger_peternakan` (`IdBlock`, `KodeBlock`, `KodePeternakan`, `KodeCycle`, `KodeKandang`, `TipeBlock`, `BlockIndex`, `PreviousHash`, `CurrentHash`, `DataPayload`, `Nonce`, `StatusBlock`, `CreatedAt`, `ValidatedAt`) VALUES
(1, 'BLK-1-0000', 2, 1, NULL, 'GENESIS', 0, '0000000000000000000000000000000000000000000000000000000000000000', '4dba86a48cbec79c52a3980225f260b531419bab699388d8fbbef68194c5624a', '{\"event\":\"GENESIS\",\"node\":\"NODE_PETERNAKAN\",\"cycle_id\":1,\"tanggal_mulai\":\"2026-03-31\",\"durasi_cycle\":25,\"sisa_hari_panen\":25}', 0, 'VALIDATED', '2026-03-31 12:19:36', '2026-03-31 12:19:36'),
(2, 'BLK-1-0001', 2, 1, 'KDG-000000001', 'KANDANG_AKTIF', 1, '4dba86a48cbec79c52a3980225f260b531419bab699388d8fbbef68194c5624a', 'd8764424543b8b200443d11701733d12420a11556b0b94aba0c03f7e5376684d', '{\"event\":\"KANDANG_AKTIF\",\"node\":\"NODE_PETERNAKAN\",\"kode_kandang\":\"KDG-000000001\",\"kode_tim\":\"TIM-000000001\",\"panjang\":10,\"lebar\":10,\"lantai\":\"Sekam\",\"kepadatan\":1,\"suhu\":30}', 0, 'VALIDATED', '2026-03-31 12:19:36', '2026-03-31 12:19:36'),
(3, 'BLK-1-0002', 2, 1, 'KDG-000000001', 'DOC_MASUK', 2, 'd8764424543b8b200443d11701733d12420a11556b0b94aba0c03f7e5376684d', 'e19d8a866445340a03e61d22cfd60fdad51de254e39e1f52c5f44f75de896c84', '{\"event\":\"DOC_MASUK\",\"node\":\"NODE_PETERNAKAN\",\"kode_doc\":\"DOC-000000001\",\"kode_kandang\":\"KDG-000000001\",\"brand_doc\":\"Ayam Broiler\",\"tipe_ayam\":\"Broiler\",\"tanggal_masuk\":\"2026-03-31\",\"jumlah_dipesan\":100,\"jumlah_diterima\":100,\"jumlah_mati_pra_kandang\":0,\"jumlah_ditempatkan\":100,\"kondisi_awal\":\"BAIK\"}', 0, 'VALIDATED', '2026-03-31 12:19:36', '2026-03-31 12:19:36');

-- --------------------------------------------------------

--
-- Table structure for table `login`
--

CREATE TABLE `login` (
  `UserID` int NOT NULL,
  `KodePeternakan` int NOT NULL,
  `Email` varchar(255) NOT NULL,
  `Password` varchar(255) NOT NULL,
  `Role` enum('admin','user') NOT NULL DEFAULT 'user'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `login`
--

INSERT INTO `login` (`UserID`, `KodePeternakan`, `Email`, `Password`, `Role`) VALUES
(1, 1, 'peternakanrudy@gmail.com', '$2b$10$grdHufGmIi6chk3ArmNNJe65TW/m5ybE3tv3KXKY1G/FRQ3W7JWn2', 'user'),
(2, 2, 'admin@peternakan.id', '$2b$10$I.F/BYTUfWjXuZaauKOWve5K4ssQ.gHPi0GLJ7ArwUTBix29VvbX6', 'admin');

-- --------------------------------------------------------

--
-- Table structure for table `masterobat`
--

CREATE TABLE `masterobat` (
  `KodePerlengkapan` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `JenisObat` varchar(100) NOT NULL,
  `Dosis` varchar(100) NOT NULL,
  `TanggalKadaluarsa` date NOT NULL,
  `HargaObat` decimal(12,2) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `masterobat`
--

INSERT INTO `masterobat` (`KodePerlengkapan`, `KodePeternakan`, `JenisObat`, `Dosis`, `TanggalKadaluarsa`, `HargaObat`) VALUES
('PER-000000002', 2, 'Antibiotik', '1/Liter air', '2026-04-01', 14997.00);

-- --------------------------------------------------------

--
-- Table structure for table `notapenerimaan`
--

CREATE TABLE `notapenerimaan` (
  `KodePenerimaan` char(13) NOT NULL,
  `KodeOrder` char(13) NOT NULL,
  `TanggalPenerimaan` date NOT NULL,
  `NamaPenerima` char(30) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `notapenerimaan`
--

INSERT INTO `notapenerimaan` (`KodePenerimaan`, `KodeOrder`, `TanggalPenerimaan`, `NamaPenerima`) VALUES
('NPR-000000001', 'ORD-000000001', '2026-03-31', 'Rudy');

-- --------------------------------------------------------

--
-- Table structure for table `notapengiriman`
--

CREATE TABLE `notapengiriman` (
  `KodeNotaPengiriman` char(13) NOT NULL,
  `KodePengiriman` char(13) NOT NULL,
  `TanggalPenerimaan` date NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `orders`
--

CREATE TABLE `orders` (
  `KodeOrder` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `KodeSupplier` char(13) NOT NULL,
  `TanggalOrder` date NOT NULL,
  `TotalHarga` decimal(15,2) NOT NULL DEFAULT '0.00',
  `StatusOrder` enum('PROSES','SUDAH DITERIMA') NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `orders`
--

INSERT INTO `orders` (`KodeOrder`, `KodePeternakan`, `KodeSupplier`, `TanggalOrder`, `TotalHarga`, `StatusOrder`) VALUES
('ORD-000000001', 2, 'SUP-000000001', '2026-03-31', 369970.00, 'SUDAH DITERIMA');

-- --------------------------------------------------------

--
-- Table structure for table `panen`
--

CREATE TABLE `panen` (
  `KodePanen` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPanen` date NOT NULL,
  `TotalBerat` float DEFAULT NULL,
  `TotalHarga` decimal(14,2) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pemakaianfeed`
--

CREATE TABLE `pemakaianfeed` (
  `KodePemakaianFeed` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPemakaian` date NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pemakaianobat`
--

CREATE TABLE `pemakaianobat` (
  `KodePemakaianObat` char(13) NOT NULL,
  `KodePerlengkapan` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPenggunaan` date NOT NULL,
  `JumlahObat` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pemakaianperlengkapan`
--

CREATE TABLE `pemakaianperlengkapan` (
  `KodePemakaian` char(13) NOT NULL,
  `KodePerlengkapan` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPemakaian` date NOT NULL,
  `JumlahPemakaian` int NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pengiriman`
--

CREATE TABLE `pengiriman` (
  `KodePengiriman` char(13) NOT NULL,
  `KodePanen` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `KodeStaf` char(13) NOT NULL,
  `TanggalPengiriman` date NOT NULL,
  `NamaPerusahaanPengiriman` varchar(50) DEFAULT NULL,
  `AlamatTujuan` varchar(255) DEFAULT NULL,
  `StatusPengiriman` varchar(30) DEFAULT 'MENUNGGU_KURIR'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pengukuranayam`
--

CREATE TABLE `pengukuranayam` (
  `KodePengukuran` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPengukuran` date NOT NULL,
  `BeratAyam` float DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `performance`
--

CREATE TABLE `performance` (
  `KodePerformance` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalPerformance` date NOT NULL,
  `ActualAverageDailyGain` float DEFAULT NULL,
  `ActualFeedIntake` float DEFAULT NULL,
  `ActualWaterIntake` float DEFAULT NULL,
  `KeteranganPerformance` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `perlengkapan`
--

CREATE TABLE `perlengkapan` (
  `KodePerlengkapan` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `NamaPerlengkapan` varchar(100) NOT NULL,
  `KategoriPerlengkapan` enum('PAKAN','PERALATAN','OBAT') NOT NULL,
  `Satuan` varchar(20) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `perlengkapan`
--

INSERT INTO `perlengkapan` (`KodePerlengkapan`, `KodePeternakan`, `NamaPerlengkapan`, `KategoriPerlengkapan`, `Satuan`) VALUES
('PER-000000001', 2, 'Pakan Starter', 'PAKAN', 'kg'),
('PER-000000002', 2, 'Obat Ayam', 'OBAT', 'unit');

-- --------------------------------------------------------

--
-- Table structure for table `peternakan`
--

CREATE TABLE `peternakan` (
  `KodePeternakan` int NOT NULL,
  `NamaPeternakan` varchar(255) NOT NULL,
  `LokasiPeternakan` varchar(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `peternakan`
--

INSERT INTO `peternakan` (`KodePeternakan`, `NamaPeternakan`, `LokasiPeternakan`) VALUES
(1, 'Peternakan Rudy', 'Gading Serpong'),
(2, 'Admin', 'Admin');

-- --------------------------------------------------------

--
-- Table structure for table `staf`
--

CREATE TABLE `staf` (
  `KodeStaf` char(13) NOT NULL,
  `KodeTim` char(13) NOT NULL,
  `NamaStaf` varchar(255) DEFAULT NULL,
  `PosisiStaf` varchar(100) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `staf`
--

INSERT INTO `staf` (`KodeStaf`, `KodeTim`, `NamaStaf`, `PosisiStaf`) VALUES
('STF-000000001', 'TIM-000000001', 'Rudy', 'Peternak');

-- --------------------------------------------------------

--
-- Table structure for table `statuskandang`
--

CREATE TABLE `statuskandang` (
  `KodeStatus` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `UmurAyam` int DEFAULT NULL,
  `Populasi` int DEFAULT NULL,
  `BeratRataRata` float DEFAULT NULL,
  `TanggalPemeriksaan` date NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `statuskandang`
--

INSERT INTO `statuskandang` (`KodeStatus`, `KodeKandang`, `UmurAyam`, `Populasi`, `BeratRataRata`, `TanggalPemeriksaan`) VALUES
('STS-000000001', 'KDG-000000001', 0, 100, 40, '2026-03-31');

-- --------------------------------------------------------

--
-- Table structure for table `statuskematian`
--

CREATE TABLE `statuskematian` (
  `KodeStatusKematian` char(13) NOT NULL,
  `KodeKandang` char(13) NOT NULL,
  `TanggalKejadian` date NOT NULL,
  `JumlahMati` int DEFAULT NULL,
  `JumlahReject` int DEFAULT NULL,
  `BuktiKematian` blob,
  `Keterangan` varchar(200) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `stokwarehouse`
--

CREATE TABLE `stokwarehouse` (
  `KodeWarehouse` char(13) NOT NULL,
  `KodePerlengkapan` char(13) NOT NULL,
  `Jumlah` int NOT NULL,
  `StatusStok` enum('TERSEDIA','HAMPIR_HABIS','HABIS') NOT NULL DEFAULT 'TERSEDIA',
  `TanggalMasukPerlengkapan` date NOT NULL,
  `UpdatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `stokwarehouse`
--

INSERT INTO `stokwarehouse` (`KodeWarehouse`, `KodePerlengkapan`, `Jumlah`, `TanggalMasukPerlengkapan`) VALUES
('WRH-000000001', 'PER-000000001', 10, '2026-03-31'),
('WRH-000000001', 'PER-000000002', 10, '2026-03-31');

-- --------------------------------------------------------

--
-- Table structure for table `supplier`
--

CREATE TABLE `supplier` (
  `KodeSupplier` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `NamaSupplier` varchar(100) NOT NULL,
  `KontakSupplier` varchar(15) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `supplier`
--

INSERT INTO `supplier` (`KodeSupplier`, `KodePeternakan`, `NamaSupplier`, `KontakSupplier`) VALUES
('SUP-000000001', 2, 'Toko Perlengkapan Ayam', '0812345678');

-- --------------------------------------------------------

--
-- Table structure for table `timkerja`
--

CREATE TABLE `timkerja` (
  `KodeTim` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `NamaTim` varchar(255) DEFAULT NULL,
  `JumlahAnggota` int DEFAULT '0'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `timkerja`
--

INSERT INTO `timkerja` (`KodeTim`, `KodePeternakan`, `NamaTim`, `JumlahAnggota`) VALUES
('TIM-000000001', 2, 'Tim Kandang', 1);

-- --------------------------------------------------------

--
-- Table structure for table `todo`
--

CREATE TABLE `todo` (
  `IdToDo` int NOT NULL,
  `KodePeternakan` int NOT NULL,
  `Judul` varchar(255) NOT NULL,
  `Deskripsi` text,
  `IsCompleted` tinyint(1) DEFAULT '0',
  `Prioritas` enum('Low','Medium','High') DEFAULT 'Medium',
  `TenggatWaktu` date DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `todos`
--

CREATE TABLE `todos` (
  `IdToDo` int NOT NULL,
  `KodePeternakan` int NOT NULL,
  `Judul` varchar(255) NOT NULL,
  `Deskripsi` text,
  `IsCompleted` tinyint(1) DEFAULT '0',
  `Prioritas` enum('Low','Medium','High') DEFAULT 'Medium',
  `TenggatWaktu` date DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `warehouse`
--

CREATE TABLE `warehouse` (
  `KodeWarehouse` char(13) NOT NULL,
  `KodePeternakan` int NOT NULL,
  `LokasiWarehouse` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `warehouse`
--

INSERT INTO `warehouse` (`KodeWarehouse`, `KodePeternakan`, `LokasiWarehouse`) VALUES
('WRH-000000001', 2, 'Warehouse Utama'),
('WRH-000000002', 1, 'Warehouse Utama');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `blockchainidentity`
--
ALTER TABLE `blockchainidentity`
  ADD PRIMARY KEY (`IdIdentity`),
  ADD UNIQUE KEY `KodeIdentity` (`KodeIdentity`),
  ADD KEY `KodePeternakan` (`KodePeternakan`),
  ADD KEY `KodeCycle` (`KodeCycle`);

--
-- Indexes for table `codecounter`
--
ALTER TABLE `codecounter`
  ADD PRIMARY KEY (`EntityName`);

--
-- Indexes for table `cycle`
--
ALTER TABLE `cycle`
  ADD PRIMARY KEY (`KodeCycle`);

--
-- Indexes for table `detailfeed`
--
ALTER TABLE `detailfeed`
  ADD PRIMARY KEY (`KodeDetailFeed`),
  ADD KEY `idx_detailfeed_pemakaian` (`KodePemakaianFeed`),
  ADD KEY `idx_detailfeed_perlengkapan` (`KodePerlengkapan`);

--
-- Indexes for table `detailnotapenerimaan`
--
ALTER TABLE `detailnotapenerimaan`
  ADD PRIMARY KEY (`KodeDetailNota`),
  ADD KEY `KodePenerimaan` (`KodePenerimaan`);

--
-- Indexes for table `detailorder`
--
ALTER TABLE `detailorder`
  ADD PRIMARY KEY (`KodeDetailOrder`),
  ADD KEY `idx_detail_order` (`KodeOrder`);

--
-- Indexes for table `doc`
--
ALTER TABLE `doc`
  ADD PRIMARY KEY (`KodeDOC`),
  ADD KEY `KodePenerimaan` (`KodePenerimaan`),
  ADD KEY `KodeKandang` (`KodeKandang`);

--
-- Indexes for table `kandang`
--
ALTER TABLE `kandang`
  ADD PRIMARY KEY (`KodeKandang`),
  ADD KEY `idx_kandang_cycle` (`KodeCycle`),
  ADD KEY `idx_kandang_peternakan` (`KodePeternakan`),
  ADD KEY `idx_kandang_tim` (`KodeTim`);

--
-- Indexes for table `ledger_peternakan`
--
ALTER TABLE `ledger_peternakan`
  ADD PRIMARY KEY (`IdBlock`),
  ADD UNIQUE KEY `KodeBlock` (`KodeBlock`),
  ADD KEY `KodePeternakan` (`KodePeternakan`),
  ADD KEY `KodeCycle` (`KodeCycle`);

--
-- Indexes for table `login`
--
ALTER TABLE `login`
  ADD PRIMARY KEY (`UserID`),
  ADD UNIQUE KEY `Email` (`Email`),
  ADD KEY `idx_login_peternakan` (`KodePeternakan`);

--
-- Indexes for table `masterobat`
--
ALTER TABLE `masterobat`
  ADD PRIMARY KEY (`KodePerlengkapan`),
  ADD KEY `KodePeternakan` (`KodePeternakan`);

--
-- Indexes for table `notapenerimaan`
--
ALTER TABLE `notapenerimaan`
  ADD PRIMARY KEY (`KodePenerimaan`),
  ADD KEY `KodeOrder` (`KodeOrder`);

--
-- Indexes for table `notapengiriman`
--
ALTER TABLE `notapengiriman`
  ADD PRIMARY KEY (`KodeNotaPengiriman`),
  ADD KEY `KodePengiriman` (`KodePengiriman`);

--
-- Indexes for table `orders`
--
ALTER TABLE `orders`
  ADD PRIMARY KEY (`KodeOrder`),
  ADD KEY `KodeSupplier` (`KodeSupplier`),
  ADD KEY `idx_orders_status` (`KodePeternakan`,`StatusOrder`);

--
-- Indexes for table `panen`
--
ALTER TABLE `panen`
  ADD PRIMARY KEY (`KodePanen`),
  ADD KEY `KodeKandang` (`KodeKandang`);

--
-- Indexes for table `pemakaianfeed`
--
ALTER TABLE `pemakaianfeed`
  ADD PRIMARY KEY (`KodePemakaianFeed`),
  ADD KEY `idx_feed_kandang` (`KodeKandang`),
  ADD KEY `idx_feed_tanggal` (`TanggalPemakaian`),
  ADD KEY `idx_feed_date_kandang` (`TanggalPemakaian`,`KodeKandang`);

--
-- Indexes for table `pemakaianobat`
--
ALTER TABLE `pemakaianobat`
  ADD PRIMARY KEY (`KodePemakaianObat`),
  ADD KEY `KodePerlengkapan` (`KodePerlengkapan`),
  ADD KEY `KodeKandang` (`KodeKandang`);

--
-- Indexes for table `pemakaianperlengkapan`
--
ALTER TABLE `pemakaianperlengkapan`
  ADD PRIMARY KEY (`KodePemakaian`),
  ADD KEY `idx_pakai_kandang` (`KodeKandang`),
  ADD KEY `idx_pakai_tanggal` (`TanggalPemakaian`),
  ADD KEY `KodePerlengkapan` (`KodePerlengkapan`);

--
-- Indexes for table `pengiriman`
--
ALTER TABLE `pengiriman`
  ADD PRIMARY KEY (`KodePengiriman`),
  ADD KEY `idx_pengiriman_panen` (`KodePanen`),
  ADD KEY `idx_pengiriman_tanggal` (`TanggalPengiriman`),
  ADD KEY `KodeKandang` (`KodeKandang`),
  ADD KEY `KodeStaf` (`KodeStaf`);

--
-- Indexes for table `pengukuranayam`
--
ALTER TABLE `pengukuranayam`
  ADD PRIMARY KEY (`KodePengukuran`),
  ADD KEY `KodeKandang` (`KodeKandang`);

--
-- Indexes for table `performance`
--
ALTER TABLE `performance`
  ADD PRIMARY KEY (`KodePerformance`),
  ADD KEY `KodeKandang` (`KodeKandang`),
  ADD KEY `idx_perf_date_kandang` (`TanggalPerformance`,`KodeKandang`);

--
-- Indexes for table `perlengkapan`
--
ALTER TABLE `perlengkapan`
  ADD PRIMARY KEY (`KodePerlengkapan`),
  ADD KEY `idx_perlengkapan_peternakan` (`KodePeternakan`);

--
-- Indexes for table `peternakan`
--
ALTER TABLE `peternakan`
  ADD PRIMARY KEY (`KodePeternakan`);

--
-- Indexes for table `staf`
--
ALTER TABLE `staf`
  ADD PRIMARY KEY (`KodeStaf`),
  ADD KEY `KodeTim` (`KodeTim`);

--
-- Indexes for table `statuskandang`
--
ALTER TABLE `statuskandang`
  ADD PRIMARY KEY (`KodeStatus`),
  ADD KEY `idx_status_kandang` (`KodeKandang`),
  ADD KEY `idx_status_tanggal` (`TanggalPemeriksaan`),
  ADD KEY `idx_status_kandang_date` (`KodeKandang`,`TanggalPemeriksaan`);

--
-- Indexes for table `statuskematian`
--
ALTER TABLE `statuskematian`
  ADD PRIMARY KEY (`KodeStatusKematian`),
  ADD KEY `KodeKandang` (`KodeKandang`),
  ADD KEY `idx_mortality_date` (`TanggalKejadian`,`KodeKandang`);

--
-- Indexes for table `stokwarehouse`
--
ALTER TABLE `stokwarehouse`
  ADD PRIMARY KEY (`KodeWarehouse`,`KodePerlengkapan`),
  ADD KEY `idx_stok_tanggal` (`TanggalMasukPerlengkapan`),
  ADD KEY `KodePerlengkapan` (`KodePerlengkapan`);

--
-- Indexes for table `supplier`
--
ALTER TABLE `supplier`
  ADD PRIMARY KEY (`KodeSupplier`),
  ADD KEY `idx_supplier_peternakan` (`KodePeternakan`);

--
-- Indexes for table `timkerja`
--
ALTER TABLE `timkerja`
  ADD PRIMARY KEY (`KodeTim`),
  ADD KEY `KodePeternakan` (`KodePeternakan`);

--
-- Indexes for table `todo`
--
ALTER TABLE `todo`
  ADD PRIMARY KEY (`IdToDo`),
  ADD KEY `KodePeternakan` (`KodePeternakan`);

--
-- Indexes for table `todos`
--
ALTER TABLE `todos`
  ADD PRIMARY KEY (`IdToDo`),
  ADD KEY `KodePeternakan` (`KodePeternakan`);

--
-- Indexes for table `warehouse`
--
ALTER TABLE `warehouse`
  ADD PRIMARY KEY (`KodeWarehouse`),
  ADD KEY `idx_warehouse_peternakan` (`KodePeternakan`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `blockchainidentity`
--
ALTER TABLE `blockchainidentity`
  MODIFY `IdIdentity` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `cycle`
--
ALTER TABLE `cycle`
  MODIFY `KodeCycle` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `detailfeed`
--
ALTER TABLE `detailfeed`
  MODIFY `KodeDetailFeed` int NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `ledger_peternakan`
--
ALTER TABLE `ledger_peternakan`
  MODIFY `IdBlock` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

--
-- AUTO_INCREMENT for table `login`
--
ALTER TABLE `login`
  MODIFY `UserID` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `peternakan`
--
ALTER TABLE `peternakan`
  MODIFY `KodePeternakan` int NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `todo`
--
ALTER TABLE `todo`
  MODIFY `IdToDo` int NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `todos`
--
ALTER TABLE `todos`
  MODIFY `IdToDo` int NOT NULL AUTO_INCREMENT;

-- --------------------------------------------------------

--
-- Structure for view `vw_dashboard_summary`
--
DROP TABLE IF EXISTS `vw_dashboard_summary`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_dashboard_summary` AS SELECT `k`.`KodePeternakan` AS `KodePeternakan`, count(distinct `k`.`KodeKandang`) AS `TotalKandang`, coalesce(sum(`lateststatus`.`Populasi`),0) AS `TotalPopulasi`, round(avg(`k`.`SuhuKandang`),1) AS `AvgSuhu` FROM (`kandang` `k` left join (select `sk`.`KodeKandang` AS `KodeKandang`,`sk`.`Populasi` AS `Populasi` from (`statuskandang` `sk` join (select `statuskandang`.`KodeKandang` AS `KodeKandang`,max(`statuskandang`.`TanggalPemeriksaan`) AS `MaxDate` from `statuskandang` group by `statuskandang`.`KodeKandang`) `latest` on(((`sk`.`KodeKandang` = `latest`.`KodeKandang`) and (`sk`.`TanggalPemeriksaan` = `latest`.`MaxDate`))))) `lateststatus` on((`k`.`KodeKandang` = `lateststatus`.`KodeKandang`))) GROUP BY `k`.`KodePeternakan` ;

-- --------------------------------------------------------

--
-- Structure for view `vw_feed_usage_daily`
--
DROP TABLE IF EXISTS `vw_feed_usage_daily`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_feed_usage_daily` AS SELECT `pf`.`KodeKandang` AS `KodeKandang`, `k`.`KodePeternakan` AS `KodePeternakan`, `pf`.`TanggalPemakaian` AS `TanggalPemakaian`, sum(`df`.`JumlahPakan`) AS `TotalPakan` FROM ((`pemakaianfeed` `pf` join `detailfeed` `df` on((`pf`.`KodePemakaianFeed` = `df`.`KodePemakaianFeed`))) join `kandang` `k` on((`pf`.`KodeKandang` = `k`.`KodeKandang`))) GROUP BY `pf`.`KodeKandang`, `k`.`KodePeternakan`, `pf`.`TanggalPemakaian` ;

-- --------------------------------------------------------

--
-- Structure for view `vw_kandang_status`
--
DROP TABLE IF EXISTS `vw_kandang_status`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_kandang_status` AS SELECT `k`.`KodeKandang` AS `KodeKandang`, `k`.`KodePeternakan` AS `KodePeternakan`, `k`.`KodeCycle` AS `KodeCycle`, coalesce(`sk`.`Populasi`,0) AS `Populasi`, coalesce(`sk`.`UmurAyam`,0) AS `UmurAyam`, coalesce(`sk`.`BeratRataRata`,0) AS `BeratRataRata`, `sk`.`TanggalPemeriksaan` AS `TanggalPemeriksaan`, `k`.`SuhuKandang` AS `SuhuKandang`, (case when (`sk`.`Populasi` is null) then 'Persiapan' when ((`k`.`SuhuKandang` > 32) or (`k`.`SuhuKandang` < 26)) then 'Perlu Pantau' else 'Stabil' end) AS `Status` FROM (`kandang` `k` left join `statuskandang` `sk` on(((`k`.`KodeKandang` = `sk`.`KodeKandang`) and (`sk`.`TanggalPemeriksaan` = (select max(`statuskandang`.`TanggalPemeriksaan`) from `statuskandang` where (`statuskandang`.`KodeKandang` = `k`.`KodeKandang`)))))) ;

-- --------------------------------------------------------

--
-- Structure for view `vw_harvest_estimate`
--
DROP TABLE IF EXISTS `vw_harvest_estimate`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_harvest_estimate` AS SELECT `k`.`KodeKandang` AS `KodeKandang`, `k`.`KodePeternakan` AS `KodePeternakan`, `c`.`KodeCycle` AS `KodeCycle`, `c`.`TanggalMulai` AS `TanggalMulai`, `c`.`DurasiCycle` AS `DurasiCycle`, `c`.`SisaHariPanen` AS `SisaHariPanen`, (`c`.`TanggalMulai` + interval `c`.`DurasiCycle` day) AS `EstimatedHarvestDate`, coalesce(`vs`.`Populasi`,0) AS `CurrentPopulasi`, coalesce(`vs`.`BeratRataRata`,0) AS `EstimatedWeight` FROM ((`kandang` `k` join `cycle` `c` on((`k`.`KodeCycle` = `c`.`KodeCycle`))) left join `vw_kandang_status` `vs` on((`k`.`KodeKandang` = `vs`.`KodeKandang`))) ;

-- --------------------------------------------------------

--
-- Structure for view `vw_mortality_kpi`
--
DROP TABLE IF EXISTS `vw_mortality_kpi`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_mortality_kpi` AS SELECT `sm`.`KodeKandang` AS `KodeKandang`, `k`.`KodePeternakan` AS `KodePeternakan`, sum(`sm`.`JumlahMati`) AS `TotalMati`, sum(`sm`.`JumlahReject`) AS `TotalReject`, max(`sm`.`TanggalKejadian`) AS `LastMortalityDate`, coalesce(`d`.`TotalDOC`,0) AS `InitialPopulasi`, round(((sum(`sm`.`JumlahMati`) / nullif(`d`.`TotalDOC`,0)) * 100),2) AS `MortalityRate` FROM ((`statuskematian` `sm` join `kandang` `k` on((`sm`.`KodeKandang` = `k`.`KodeKandang`))) left join (select `doc`.`KodeKandang` AS `KodeKandang`, sum(greatest(0, (`doc`.`JumlahDiterima` - coalesce(`doc`.`JumlahMatiPraKandang`,0)))) AS `TotalDOC` from `doc` group by `doc`.`KodeKandang`) `d` on((`d`.`KodeKandang` = `k`.`KodeKandang`))) GROUP BY `sm`.`KodeKandang`, `k`.`KodePeternakan`, `d`.`TotalDOC` ;

-- --------------------------------------------------------

--
-- Structure for view `vw_performance_summary`
--
DROP TABLE IF EXISTS `vw_performance_summary`;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW `vw_performance_summary` AS SELECT `p`.`KodeKandang` AS `KodeKandang`, `k`.`KodePeternakan` AS `KodePeternakan`, round(avg(`p`.`ActualAverageDailyGain`),2) AS `AvgADG`, round(avg(`p`.`ActualFeedIntake`),2) AS `AvgFeedIntake`, round(avg(`p`.`ActualWaterIntake`),2) AS `AvgWaterIntake`, max(`p`.`TanggalPerformance`) AS `LastRecordDate` FROM (`performance` `p` join `kandang` `k` on((`p`.`KodeKandang` = `k`.`KodeKandang`))) GROUP BY `p`.`KodeKandang`, `k`.`KodePeternakan` ;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `blockchainidentity`
--
ALTER TABLE `blockchainidentity`
  ADD CONSTRAINT `blockchainidentity_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON UPDATE CASCADE,
  ADD CONSTRAINT `blockchainidentity_ibfk_2` FOREIGN KEY (`KodeCycle`) REFERENCES `cycle` (`KodeCycle`) ON UPDATE CASCADE;

--
-- Constraints for table `detailfeed`
--
ALTER TABLE `detailfeed`
  ADD CONSTRAINT `fk_detailfeed_pemakaian` FOREIGN KEY (`KodePemakaianFeed`) REFERENCES `pemakaianfeed` (`KodePemakaianFeed`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_detailfeed_perlengkapan` FOREIGN KEY (`KodePerlengkapan`) REFERENCES `perlengkapan` (`KodePerlengkapan`) ON UPDATE CASCADE;

--
-- Constraints for table `detailnotapenerimaan`
--
ALTER TABLE `detailnotapenerimaan`
  ADD CONSTRAINT `detailnotapenerimaan_ibfk_1` FOREIGN KEY (`KodePenerimaan`) REFERENCES `notapenerimaan` (`KodePenerimaan`);

--
-- Constraints for table `detailorder`
--
ALTER TABLE `detailorder`
  ADD CONSTRAINT `detailorder_ibfk_1` FOREIGN KEY (`KodeOrder`) REFERENCES `orders` (`KodeOrder`) ON DELETE CASCADE;

--
-- Constraints for table `doc`
--
ALTER TABLE `doc`
  ADD CONSTRAINT `doc_ibfk_1` FOREIGN KEY (`KodePenerimaan`) REFERENCES `notapenerimaan` (`KodePenerimaan`),
  ADD CONSTRAINT `doc_ibfk_2` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `kandang`
--
ALTER TABLE `kandang`
  ADD CONSTRAINT `kandang_ibfk_1` FOREIGN KEY (`KodeCycle`) REFERENCES `cycle` (`KodeCycle`),
  ADD CONSTRAINT `kandang_ibfk_2` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`),
  ADD CONSTRAINT `kandang_ibfk_3` FOREIGN KEY (`KodeTim`) REFERENCES `timkerja` (`KodeTim`);

--
-- Constraints for table `ledger_peternakan`
--
ALTER TABLE `ledger_peternakan`
  ADD CONSTRAINT `ledger_peternakan_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON UPDATE CASCADE,
  ADD CONSTRAINT `ledger_peternakan_ibfk_2` FOREIGN KEY (`KodeCycle`) REFERENCES `cycle` (`KodeCycle`) ON UPDATE CASCADE;

--
-- Constraints for table `login`
--
ALTER TABLE `login`
  ADD CONSTRAINT `fk_login_peternakan` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON UPDATE CASCADE;

--
-- Constraints for table `masterobat`
--
ALTER TABLE `masterobat`
  ADD CONSTRAINT `masterobat_ibfk_1` FOREIGN KEY (`KodePerlengkapan`) REFERENCES `perlengkapan` (`KodePerlengkapan`) ON DELETE CASCADE,
  ADD CONSTRAINT `masterobat_ibfk_2` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON DELETE CASCADE;

--
-- Constraints for table `notapenerimaan`
--
ALTER TABLE `notapenerimaan`
  ADD CONSTRAINT `notapenerimaan_ibfk_1` FOREIGN KEY (`KodeOrder`) REFERENCES `orders` (`KodeOrder`);

--
-- Constraints for table `notapengiriman`
--
ALTER TABLE `notapengiriman`
  ADD CONSTRAINT `notapengiriman_ibfk_1` FOREIGN KEY (`KodePengiriman`) REFERENCES `pengiriman` (`KodePengiriman`);

--
-- Constraints for table `orders`
--
ALTER TABLE `orders`
  ADD CONSTRAINT `orders_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`),
  ADD CONSTRAINT `orders_ibfk_2` FOREIGN KEY (`KodeSupplier`) REFERENCES `supplier` (`KodeSupplier`);

--
-- Constraints for table `panen`
--
ALTER TABLE `panen`
  ADD CONSTRAINT `panen_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `pemakaianfeed`
--
ALTER TABLE `pemakaianfeed`
  ADD CONSTRAINT `pemakaianfeed_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`) ON UPDATE CASCADE;

--
-- Constraints for table `pemakaianobat`
--
ALTER TABLE `pemakaianobat`
  ADD CONSTRAINT `pemakaianobat_ibfk_1` FOREIGN KEY (`KodePerlengkapan`) REFERENCES `perlengkapan` (`KodePerlengkapan`),
  ADD CONSTRAINT `pemakaianobat_ibfk_2` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `pemakaianperlengkapan`
--
ALTER TABLE `pemakaianperlengkapan`
  ADD CONSTRAINT `pemakaianperlengkapan_ibfk_1` FOREIGN KEY (`KodePerlengkapan`) REFERENCES `perlengkapan` (`KodePerlengkapan`),
  ADD CONSTRAINT `pemakaianperlengkapan_ibfk_2` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `pengiriman`
--
ALTER TABLE `pengiriman`
  ADD CONSTRAINT `pengiriman_ibfk_1` FOREIGN KEY (`KodePanen`) REFERENCES `panen` (`KodePanen`),
  ADD CONSTRAINT `pengiriman_ibfk_2` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`),
  ADD CONSTRAINT `pengiriman_ibfk_3` FOREIGN KEY (`KodeStaf`) REFERENCES `staf` (`KodeStaf`);

--
-- Constraints for table `pengukuranayam`
--
ALTER TABLE `pengukuranayam`
  ADD CONSTRAINT `pengukuranayam_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `performance`
--
ALTER TABLE `performance`
  ADD CONSTRAINT `performance_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `perlengkapan`
--
ALTER TABLE `perlengkapan`
  ADD CONSTRAINT `perlengkapan_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON DELETE CASCADE;

--
-- Constraints for table `staf`
--
ALTER TABLE `staf`
  ADD CONSTRAINT `staf_ibfk_1` FOREIGN KEY (`KodeTim`) REFERENCES `timkerja` (`KodeTim`);

--
-- Constraints for table `statuskandang`
--
ALTER TABLE `statuskandang`
  ADD CONSTRAINT `statuskandang_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `statuskematian`
--
ALTER TABLE `statuskematian`
  ADD CONSTRAINT `statuskematian_ibfk_1` FOREIGN KEY (`KodeKandang`) REFERENCES `kandang` (`KodeKandang`);

--
-- Constraints for table `stokwarehouse`
--
ALTER TABLE `stokwarehouse`
  ADD CONSTRAINT `stokwarehouse_ibfk_1` FOREIGN KEY (`KodeWarehouse`) REFERENCES `warehouse` (`KodeWarehouse`),
  ADD CONSTRAINT `stokwarehouse_ibfk_2` FOREIGN KEY (`KodePerlengkapan`) REFERENCES `perlengkapan` (`KodePerlengkapan`);

--
-- Constraints for table `supplier`
--
ALTER TABLE `supplier`
  ADD CONSTRAINT `supplier_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON DELETE CASCADE;

--
-- Constraints for table `timkerja`
--
ALTER TABLE `timkerja`
  ADD CONSTRAINT `timkerja_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON DELETE CASCADE;

--
-- Constraints for table `todo`
--
ALTER TABLE `todo`
  ADD CONSTRAINT `todo_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON UPDATE CASCADE;

--
-- Constraints for table `todos`
--
ALTER TABLE `todos`
  ADD CONSTRAINT `todos_ibfk_1` FOREIGN KEY (`KodePeternakan`) REFERENCES `peternakan` (`KodePeternakan`) ON DELETE CASCADE;
COMMIT;

-- --------------------------------------------------------
-- Indexes for EVM & Blockchain Audit
-- --------------------------------------------------------
ALTER TABLE `ledger_peternakan`
  ADD KEY `idx_ledger_evm_tx` (`EvmTxHash`),
  ADD KEY `idx_ledger_current_hash` (`CurrentHash`);

-- --------------------------------------------------------
-- Table structure for table `audit_log`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `audit_log` (
  `IdAudit` bigint NOT NULL AUTO_INCREMENT,
  `TableName` varchar(64) NOT NULL,
  `ActionType` enum('INSERT','UPDATE','DELETE') NOT NULL,
  `RecordKey` varchar(64) NOT NULL,
  `Details` json DEFAULT NULL,
  `CreatedAt` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`IdAudit`),
  KEY `idx_audit_table` (`TableName`,`CreatedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------
-- Automated Triggers (Peternakan)
-- --------------------------------------------------------
DELIMITER $$

DROP TRIGGER IF EXISTS `trg_stokwarehouse_before_insert`$$
CREATE TRIGGER `trg_stokwarehouse_before_insert` BEFORE INSERT ON `stokwarehouse` FOR EACH ROW
BEGIN
  IF NEW.Jumlah < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stok warehouse tidak boleh bernilai negatif';
  END IF;
  SET NEW.StatusStok = CASE
    WHEN NEW.Jumlah = 0 THEN 'HABIS'
    WHEN NEW.Jumlah <= 5 THEN 'HAMPIR_HABIS'
    ELSE 'TERSEDIA'
  END;
END$$

DROP TRIGGER IF EXISTS `trg_stokwarehouse_before_update`$$
CREATE TRIGGER `trg_stokwarehouse_before_update` BEFORE UPDATE ON `stokwarehouse` FOR EACH ROW
BEGIN
  IF NEW.Jumlah < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stok warehouse tidak boleh bernilai negatif';
  END IF;
  SET NEW.StatusStok = CASE
    WHEN NEW.Jumlah = 0 THEN 'HABIS'
    WHEN NEW.Jumlah <= 5 THEN 'HAMPIR_HABIS'
    ELSE 'TERSEDIA'
  END;
END$$

DROP TRIGGER IF EXISTS `trg_staf_after_insert`$$
CREATE TRIGGER `trg_staf_after_insert` AFTER INSERT ON `staf` FOR EACH ROW
BEGIN
  UPDATE `timkerja`
  SET `JumlahAnggota` = (SELECT COUNT(*) FROM `staf` WHERE `KodeTim` = NEW.KodeTim)
  WHERE `KodeTim` = NEW.KodeTim;
END$$

DROP TRIGGER IF EXISTS `trg_staf_after_delete`$$
CREATE TRIGGER `trg_staf_after_delete` AFTER DELETE ON `staf` FOR EACH ROW
BEGIN
  UPDATE `timkerja`
  SET `JumlahAnggota` = (SELECT COUNT(*) FROM `staf` WHERE `KodeTim` = OLD.KodeTim)
  WHERE `KodeTim` = OLD.KodeTim;
END$$

DROP TRIGGER IF EXISTS `trg_detailorder_after_insert`$$
CREATE TRIGGER `trg_detailorder_after_insert` AFTER INSERT ON `detailorder` FOR EACH ROW
BEGIN
  UPDATE `orders`
  SET `TotalHarga` = COALESCE((SELECT SUM(Subtotal) FROM `detailorder` WHERE `KodeOrder` = NEW.KodeOrder), 0)
  WHERE `KodeOrder` = NEW.KodeOrder;
END$$

DROP TRIGGER IF EXISTS `trg_detailorder_after_update`$$
CREATE TRIGGER `trg_detailorder_after_update` AFTER UPDATE ON `detailorder` FOR EACH ROW
BEGIN
  UPDATE `orders`
  SET `TotalHarga` = COALESCE((SELECT SUM(Subtotal) FROM `detailorder` WHERE `KodeOrder` = NEW.KodeOrder), 0)
  WHERE `KodeOrder` = NEW.KodeOrder;
END$$

DROP TRIGGER IF EXISTS `trg_detailorder_after_delete`$$
CREATE TRIGGER `trg_detailorder_after_delete` AFTER DELETE ON `detailorder` FOR EACH ROW
BEGIN
  UPDATE `orders`
  SET `TotalHarga` = COALESCE((SELECT SUM(Subtotal) FROM `detailorder` WHERE `KodeOrder` = OLD.KodeOrder), 0)
  WHERE `KodeOrder` = OLD.KodeOrder;
END$$

DROP TRIGGER IF EXISTS `trg_ledger_peternakan_after_insert`$$
CREATE TRIGGER `trg_ledger_peternakan_after_insert` AFTER INSERT ON `ledger_peternakan` FOR EACH ROW
BEGIN
  UPDATE `blockchainidentity`
  SET `LatestBlockHash` = NEW.CurrentHash,
      `TotalBlocks` = (SELECT COUNT(*) FROM `ledger_peternakan` WHERE `KodeCycle` = NEW.KodeCycle AND `KodePeternakan` = NEW.KodePeternakan)
  WHERE `KodeCycle` = NEW.KodeCycle AND `KodePeternakan` = NEW.KodePeternakan;

  INSERT INTO `audit_log` (`TableName`, `ActionType`, `RecordKey`, `Details`)
  VALUES ('ledger_peternakan', 'INSERT', NEW.KodeBlock, JSON_OBJECT('tipeBlock', NEW.TipeBlock, 'blockIndex', NEW.BlockIndex, 'currentHash', NEW.CurrentHash));
END$$

DROP TRIGGER IF EXISTS `trg_ledger_peternakan_before_update`$$
CREATE TRIGGER `trg_ledger_peternakan_before_update` BEFORE UPDATE ON `ledger_peternakan` FOR EACH ROW
BEGIN
  IF OLD.StatusBlock = 'VALIDATED' AND (
    NEW.CurrentHash <> OLD.CurrentHash OR
    NEW.PreviousHash <> OLD.PreviousHash OR
    NEW.BlockIndex <> OLD.BlockIndex OR
    NEW.DataPayload <> OLD.DataPayload
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Immutable ledger violation: validated block cryptographic fields cannot be modified';
  END IF;
END$$

DELIMITER ;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
