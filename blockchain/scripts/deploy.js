const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying SmartPoultrySupplyChain with account:", deployer.address);

  const SmartPoultrySupplyChain = await hre.ethers.getContractFactory("SmartPoultrySupplyChain");
  const contract = await SmartPoultrySupplyChain.deploy();
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const network = await hre.ethers.provider.getNetwork();

  console.log(`SmartPoultrySupplyChain deployed to: ${contractAddress} (chainId: ${network.chainId})`);

  // Read compiled artifact for ABI
  const artifactPath = path.join(
    __dirname,
    "..",
    "artifacts",
    "contracts",
    "SmartPoultrySupplyChain.sol",
    "SmartPoultrySupplyChain.json"
  );
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir, { recursive: true });
  }

  const configData = {
    contractName: "SmartPoultrySupplyChain",
    contractAddress,
    network: hre.network.name,
    chainId: Number(network.chainId),
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    abi: artifact.abi
  };

  const outputPath = path.join(deploymentsDir, "contract-config.json");
  fs.writeFileSync(outputPath, JSON.stringify(configData, null, 2), "utf8");
  console.log(`Saved deployment config & ABI to: ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
