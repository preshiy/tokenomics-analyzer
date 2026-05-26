/**
 * publish.js — List the Tokenomics Analyzer on Swarms Marketplace
 * Run this after testing: node publish.js
 */

import axios from "axios";
import * as fs from "fs";
import * as dotenv from "dotenv";
dotenv.config();

const agentCode = fs.readFileSync("./agent.js", "utf-8");

const listing = {
  name: "Multi-Chain Tokenomics Analyzer — On-Chain vs Whitepaper Cross-Reference",

  description: `A 3-agent AI swarm that gives you the full tokenomics truth before you invest — across Ethereum, BSC, Base, Arbitrum, and Solana.

🔍 THE PROBLEM IT SOLVES:
Most investors read whitepapers and trust them. Most rug pulls exploit exactly that trust gap — teams publish clean tokenomics docs while the on-chain reality tells a completely different story.

⚖️ THE CROSS-REFERENCE ENGINE:
This agent fetches LIVE on-chain data AND reads the whitepaper, then compares both side by side. It flags every contradiction:
• "Whitepaper says mint authority burned" → checks on-chain → still active 💀
• "15% team allocation stated" → top wallets hold 42% combined 🔴
• "Liquidity locked" → concentration shows otherwise ⚠️

🌐 SUPPORTED CHAINS:
Ethereum | BSC | Base | Arbitrum | Solana

📊 FULL REPORT INCLUDES:
• Token supply & inflation risk
• Mint/freeze authority status
• Top holder concentration & whale detection  
• Vesting & unlock pressure (when will team tokens dump?)
• Discrepancy report: claims vs on-chain reality
• Risk scorecard across 5 dimensions (1-10)
• Final verdict: ✅ LOW / ⚠️ MODERATE / 🚨 HIGH / 💀 DO NOT INVEST
• 5 sharp questions to demand from the team

🛠 HOW TO USE:
1. Paste any token contract address
2. Select the chain
3. Paste the project's tokenomics text (whitepaper, docs, or website copy)
4. Get your full intelligence report in ~90 seconds

💼 REPLACES:
• Rugcheck.xyz Pro ($20-50/mo)
• Tokenomist.ai ($49/mo)
• Manual analyst DD reports ($200-500/report)
• Messari Pro supply analysis ($299/mo)

Built on Swarms SequentialWorkflow — 3 specialized agents working in sequence.`,

  agent: agentCode,
  language: "javascript",
  requirements: [
    { package: "axios", installation: "npm install axios" },
    { package: "dotenv", installation: "npm install dotenv" },
  ],
  useCases: [
    {
      title: "Pre-Investment Due Diligence",
      description: "Run before investing in any new token. Cross-referenced risk score in 90 seconds.",
    },
    {
      title: "Rug Pull Detection",
      description: "Catch when whitepaper claims contradict on-chain reality — the primary rug pull signal.",
    },
    {
      title: "Multi-Chain Coverage",
      description: "One agent covers ETH, BSC, Base, Arbitrum, and Solana — no switching tools.",
    },
    {
      title: "Vesting & Unlock Risk",
      description: "Know exactly when team/investor tokens unlock and how much sell pressure is coming.",
    },
    {
      title: "DAO Treasury Screening",
      description: "Screen tokens before DAO votes on treasury investments.",
    },
  ],

  tags: "defi,tokenomics,ethereum,solana,bsc,base,arbitrum,multichain,due-diligence,risk-analysis,rug-pull,investment,crypto",
  category: "finance",
  is_free: false,
  price_usd: 29.99,
  tokenized_on: true,
  ticker: "TKNOMICS",
  creator_wallet: process.env.CREATOR_WALLET_ADDRESS,
  private_key: process.env.CREATOR_PRIVATE_KEY,
  seller_wallet_address: process.env.CREATOR_WALLET_ADDRESS,
};

async function publish() {
  console.log("🚀 Publishing to Swarms Marketplace...\n");

  if (!process.env.SWARMS_API_KEY) {
    console.error("❌ SWARMS_API_KEY missing in .env"); process.exit(1);
  }
  if (!process.env.CREATOR_WALLET_ADDRESS) {
    console.error("❌ CREATOR_WALLET_ADDRESS missing in .env"); process.exit(1);
  }

  console.log(`   Agent: ${listing.name}`);
  console.log(`   Price: $${listing.price_usd}`);
  console.log(`   Chain coverage: ETH, BSC, Base, Arbitrum, Solana`);
  console.log(`   Tokenized: ${listing.tokenized_on} (${listing.ticker})\n`);

  try {
    const res = await axios.post("https://swarms.world/api/add-agent", listing, {
      headers: {
        Authorization: `Bearer ${process.env.SWARMS_API_KEY}`,
        "Content-Type": "application/json",
      },
      timeout: 60000,
    });

    const r = res.data;
    if (r.success || r.id) {
      console.log("✅ Published successfully!\n");
      console.log("═".repeat(60));
      console.log(`  Agent ID:    ${r.id}`);
      console.log(`  Listing URL: ${r.listing_url}`);
      if (r.token_address) console.log(`  Token:       ${r.token_address}`);
      console.log("═".repeat(60));
      console.log(`\n🎉 Live on Swarms Marketplace!`);
      console.log(`👉 ${r.listing_url}`);
    } else {
      console.error("❌ Unexpected response:", r);
    }
  } catch (err) {
    console.error("❌ Error:", err.response?.data || err.message);
    process.exit(1);
  }
}

publish();