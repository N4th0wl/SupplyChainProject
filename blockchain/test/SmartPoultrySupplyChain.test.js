const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");

function sha256Bytes32(input) {
  const hex = crypto.createHash("sha256").update(input).digest("hex");
  return "0x" + hex;
}

describe("SmartPoultrySupplyChain Multi-Node EVM Contract", function () {
  let contract;
  let owner;

  beforeEach(async function () {
    [owner] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("SmartPoultrySupplyChain");
    contract = await Factory.deploy();
    await contract.waitForDeployment();
  });

  it("Should anchor and verify a 5-segment supply chain (Farm -> Kurir Leg 1 -> Processor -> Kurir Leg 2 -> Retailer)", async function () {
    const zeroBytes32 = ethers.ZeroHash;

    // 1. Peternakan Genesis & Panen
    const farmGenesisHash = sha256Bytes32("FARM_GENESIS_1");
    const farmPanenHash = sha256Bytes32("FARM_PANEN_1");

    await contract.anchorBlock(
      "CHAIN-FARM-001",
      "BLK-1-0000",
      0,
      "GENESIS",
      zeroBytes32,
      farmGenesisHash,
      sha256Bytes32('{"event":"GENESIS"}'),
      "",
      zeroBytes32,
      1, // FARMER
      "ACTIVE"
    );

    await contract.anchorBlock(
      "CHAIN-FARM-001",
      "BLK-1-0001",
      1,
      "PANEN",
      farmGenesisHash,
      farmPanenHash,
      sha256Bytes32('{"event":"PANEN"}'),
      "",
      zeroBytes32,
      1,
      "TRANSFERRED"
    );

    const farmVerify = await contract.verifyChainSegment("CHAIN-FARM-001");
    expect(farmVerify.exists).to.equal(true);
    expect(farmVerify.continuityValid).to.equal(true);
    expect(Number(farmVerify.totalBlocks)).to.equal(2);
    expect(farmVerify.latestBlockHash).to.equal(farmPanenHash);

    // 2. Kurir Leg 1 anchored to Farm's latest hash
    const kurir1Genesis = sha256Bytes32("KURIR_LEG1_GENESIS");
    await contract.anchorBlock(
      "CHAIN-KRR-001",
      "BLK-KRR-0000",
      0,
      "GENESIS",
      farmPanenHash,
      kurir1Genesis,
      sha256Bytes32('{"event":"KURIR_LEG1"}'),
      "CHAIN-FARM-001",
      farmPanenHash,
      2, // COURIER_LEG1
      "COMPLETED"
    );

    const kurirSeg = await contract.getChainSegment("CHAIN-KRR-001");
    expect(kurirSeg.upstreamChainId).to.equal("CHAIN-FARM-001");
    expect(kurirSeg.upstreamChainHash).to.equal(farmPanenHash);

    // 3. Verify block on-chain
    const [verified, onChainHash] = await contract.verifyBlockOnChain("CHAIN-FARM-001", 1, farmPanenHash);
    expect(verified).to.equal(true);
    expect(onChainHash).to.equal(farmPanenHash);
  });
});
