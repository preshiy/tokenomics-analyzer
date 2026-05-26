/**
 * ============================================================
 *  TOKENOMICS ANALYZER — Multi-Chain Intelligence Agent
 * ============================================================
 *  Chains:   Ethereum, BSC, Base, Arbitrum, Solana
 *  Stack:    Node.js + Swarms API (3-agent SequentialWorkflow)
 *  Feature:  Cross-references whitepaper claims vs on-chain
 *            reality to surface rug pulls & hidden risks
 * ============================================================
 */

import axios from "axios";
import * as dotenv from "dotenv";
dotenv.config();

// ─── RPC Endpoints (all free, no API key needed) ─────────────────────────────

const RPC = {
  ethereum: [
    "https://rpc.ankr.com/eth",
    "https://eth.drpc.org",
    "https://cloudflare-eth.com",
  ],
  bsc: [
    "https://bsc-dataseed1.binance.org",
    "https://bsc-dataseed2.binance.org",
    "https://rpc.ankr.com/bsc",
  ],
  base: [
    "https://mainnet.base.org",
    "https://base.drpc.org",
    "https://rpc.ankr.com/base",
  ],
  arbitrum: [
    "https://arb1.arbitrum.io/rpc",
    "https://arbitrum.drpc.org",
    "https://rpc.ankr.com/arbitrum",
  ],
  solana: [
    "https://api.mainnet-beta.solana.com",
    "https://solana.drpc.org",
    "https://rpc.ankr.com/solana",
  ],
};

// EVM ABI fragments — only what we need
const ERC20_ABI_CALLS = {
  totalSupply: "0x18160ddd",
  decimals: "0x313ce567",
  name: "0x06fdde03",
  symbol: "0x95d89b41",
  owner: "0x8da5cb5b",
};

// ─── Helper: Try each RPC until one works ────────────────────────────────────

async function evmCall(chain, method, params) {
  const endpoints = RPC[chain];
  let lastError;
  for (const url of endpoints) {
    try {
      const res = await axios.post(
        url,
        { jsonrpc: "2.0", id: 1, method, params },
        { timeout: 10000 }
      );
      if (res.data?.result !== undefined && res.data.result !== null) {
        return res.data.result;
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`All ${chain} RPCs failed: ${lastError?.message}`);
}

async function solanaCall(method, params) {
  const endpoints = RPC.solana;
  let lastError;
  for (const url of endpoints) {
    try {
      const res = await axios.post(
        url,
        { jsonrpc: "2.0", id: 1, method, params },
        { timeout: 10000 }
      );
      if (res.data?.result !== undefined) return res.data.result;
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`All Solana RPCs failed: ${lastError?.message}`);
}

// ─── Helper: Decode hex to readable values ───────────────────────────────────

function hexToDecimal(hex) {
  if (!hex || hex === "0x") return 0;
  return parseInt(hex, 16);
}

function hexToString(hex) {
  if (!hex || hex === "0x") return "Unknown";
  try {
    // ABI-encoded string: skip first 64 chars (offset), next 64 (length), rest is data
    const noPrefix = hex.slice(2);
    const offset = parseInt(noPrefix.slice(0, 64), 16) * 2;
    const length = parseInt(noPrefix.slice(offset, offset + 64), 16) * 2;
    const strHex = noPrefix.slice(offset + 64, offset + 64 + length);
    let result = "";
    for (let i = 0; i < strHex.length; i += 2) {
      const code = parseInt(strHex.slice(i, i + 2), 16);
      if (code > 0) result += String.fromCharCode(code);
    }
    return result || "Unknown";
  } catch {
    return "Unknown";
  }
}

// ─── On-Chain Fetcher: EVM Chains ────────────────────────────────────────────

async function fetchEVMData(tokenAddress, chain) {
  console.log(`\n🔗 Fetching ${chain.toUpperCase()} on-chain data...`);

  const addr = tokenAddress.toLowerCase();
  const paddedAddr = "000000000000000000000000" + addr.slice(2);

  try {
    // Parallel calls for speed
    const [supplyHex, decimalsHex, nameHex, symbolHex] = await Promise.all([
      evmCall(chain, "eth_call", [{ to: addr, data: ERC20_ABI_CALLS.totalSupply }, "latest"]),
      evmCall(chain, "eth_call", [{ to: addr, data: ERC20_ABI_CALLS.decimals }, "latest"]),
      evmCall(chain, "eth_call", [{ to: addr, data: ERC20_ABI_CALLS.name }, "latest"]),
      evmCall(chain, "eth_call", [{ to: addr, data: ERC20_ABI_CALLS.symbol }, "latest"]),
    ]);

    const decimals = hexToDecimal(decimalsHex);
    const rawSupply = BigInt(supplyHex || "0x0");
    const totalSupply = Number(rawSupply) / Math.pow(10, decimals);
    const name = hexToString(nameHex);
    const symbol = hexToString(symbolHex);

    // Try to get owner (many tokens have this)
    let owner = "Not available";
    try {
      const ownerHex = await evmCall(chain, "eth_call", [
        { to: addr, data: ERC20_ABI_CALLS.owner },
        "latest",
      ]);
      if (ownerHex && ownerHex !== "0x") {
        owner = "0x" + ownerHex.slice(26);
      }
    } catch {}

    // Check if contract is verified / get bytecode size
    const code = await evmCall(chain, "eth_getCode", [addr, "latest"]);
    const hasContract = code && code !== "0x" && code.length > 2;

    console.log(`✅ ${chain.toUpperCase()} data fetched — ${name} (${symbol})`);

    return {
      chain,
      tokenAddress,
      name,
      symbol,
      totalSupply: totalSupply.toLocaleString(),
      decimals,
      owner,
      contractExists: hasContract,
      mintAuthorityNote:
        "EVM tokens: check if owner can mint via contract functions — owner address above",
      dataSource: "Free public RPC — no API key",
    };
  } catch (err) {
    console.error(`❌ ${chain} fetch error:`, err.message);
    return {
      chain,
      tokenAddress,
      error: err.message,
      note: "On-chain fetch failed — agent will analyze whitepaper only",
    };
  }
}

// ─── On-Chain Fetcher: Solana ─────────────────────────────────────────────────

async function fetchSolanaData(tokenAddress) {
  console.log(`\n🔗 Fetching SOLANA on-chain data...`);

  try {
    const [supply, holdersResult, mintInfo] = await Promise.all([
      solanaCall("getTokenSupply", [tokenAddress]),
      solanaCall("getTokenLargestAccounts", [tokenAddress]),
      solanaCall("getAccountInfo", [tokenAddress, { encoding: "jsonParsed" }]),
    ]);

    const holders = holdersResult?.value || [];
    const info = mintInfo?.value?.data?.parsed?.info;
    const totalSupply = parseFloat(supply?.value?.uiAmount || 0);
    const decimals = supply?.value?.decimals || 0;

    const topHolders = holders.slice(0, 5).map((h) => {
      const amount = parseFloat(h.uiAmount ?? h.amount / Math.pow(10, decimals));
      return {
        address: h.address,
        amount: amount.toLocaleString(),
        percentage: ((amount / totalSupply) * 100).toFixed(2) + "%",
      };
    });

    const top10Pct = holders.slice(0, 10).reduce((sum, h) => {
      const amount = parseFloat(h.uiAmount ?? h.amount / Math.pow(10, decimals));
      return sum + (amount / totalSupply) * 100;
    }, 0);

    console.log("✅ Solana data fetched");

    return {
      chain: "solana",
      tokenAddress,
      totalSupply: totalSupply.toLocaleString(),
      decimals,
      mintAuthorityActive: info?.mintAuthority != null,
      freezeAuthorityActive: info?.freezeAuthority != null,
      top10HolderConcentration: top10Pct.toFixed(2) + "%",
      topHolders,
      dataSource: "Free public Solana RPC",
    };
  } catch (err) {
    console.error("❌ Solana fetch error:", err.message);
    return {
      chain: "solana",
      tokenAddress,
      error: err.message,
      note: "On-chain fetch failed — agent will analyze whitepaper only",
    };
  }
}

// ─── Router: Pick the right fetcher by chain ─────────────────────────────────

async function fetchOnChainData(tokenAddress, chain) {
  const c = chain.toLowerCase().trim();
  if (c === "solana" || c === "sol") return fetchSolanaData(tokenAddress);
  if (["ethereum", "eth", "bsc", "base", "arbitrum"].includes(c))
    return fetchEVMData(tokenAddress, c === "eth" ? "ethereum" : c);
  throw new Error(
    `Unsupported chain: "${chain}". Supported: ethereum, bsc, base, arbitrum, solana`
  );
}

// ─── Swarms 3-Agent Sequential Workflow ──────────────────────────────────────

async function runTokenomicsSwarm({ tokenAddress, chain, whitepaperText, onChainData }) {
  console.log("\n🐝 Launching 3-agent Swarms sequential workflow...");

  const task = `
You are part of a tokenomics analysis swarm. Analyze the following token thoroughly.

CHAIN: ${chain.toUpperCase()}
TOKEN ADDRESS: ${tokenAddress}

LIVE ON-CHAIN DATA:
${JSON.stringify(onChainData, null, 2)}

WHITEPAPER / TOKENOMICS TEXT FROM PROJECT:
---
${whitepaperText}
---

Each agent must complete their specialized analysis. Be precise, cite numbers, and flag every risk clearly.
`;

  const payload = {
    name: "Multi-Chain Tokenomics Analyzer",
    description: "3-agent swarm: on-chain data + whitepaper extraction + cross-reference verdict",
    swarm_type: "SequentialWorkflow",
    task,
    agents: [
      {
        agent_name: "On-Chain Data Interpreter",
        description: "Reads and interprets live blockchain data into structured tokenomics metrics",
        system_prompt: `You are a senior blockchain data analyst covering Ethereum, BSC, Base, Arbitrum, and Solana.

Interpret the on-chain data provided and produce a structured analysis:

1. TOKEN IDENTITY
   - Name, symbol, chain, contract address
   - Total supply and what market cap looks like at $0.01 / $0.10 / $1.00

2. SUPPLY & MINT RISK
   - Is minting still possible? (mint authority active = 🔴 HIGH risk — team can inflate supply)
   - For EVM: is there an owner who could call mint functions?
   - For Solana: is mint authority burned?

3. HOLDER CONCENTRATION (Solana)
   - Top holder breakdown with percentages
   - Risk level: >50% top 10 = 💀 CRITICAL, 30-50% = 🔴 HIGH, 15-30% = 🟡 MEDIUM, <15% = 🟢 LOW

4. CONTRACT RISK (EVM)
   - Does contract exist and is verified?
   - Owner address — is it a multisig or single wallet?

5. ON-CHAIN RED FLAGS — list each with: 🟢 LOW 🟡 MEDIUM 🔴 HIGH 💀 CRITICAL
6. ON-CHAIN GREEN FLAGS — list positive signals

Be specific with every number. Never generalize.`,
        model_name: "claude-sonnet-4-20250514",
        max_loops: 1,
        temperature: 0.2,
      },
      {
        agent_name: "Whitepaper Tokenomics Extractor",
        description: "Extracts, structures, and stress-tests all tokenomics claims from documentation",
        system_prompt: `You are a crypto investment analyst who specializes in dissecting tokenomics whitepapers.

Extract every claim from the whitepaper text and stress-test it:

1. ALLOCATION TABLE
   - Extract every allocation bucket (team, investors, public, ecosystem, treasury, liquidity, etc.)
   - Total must = 100%. If not → 💀 CRITICAL discrepancy
   - Flag team + insider allocation >20% as 🔴 HIGH risk
   - Flag any single party >30% as 💀 CRITICAL

2. VESTING & UNLOCK SCHEDULE
   - List every vesting period and cliff date
   - Estimate monthly unlock pressure (tokens per month hitting market)
   - Cliff within 3 months → 💀 CRITICAL sell pressure
   - Cliff within 6 months → 🔴 HIGH sell pressure

3. TOTAL SUPPLY & INFLATION
   - Stated total supply — does it match on-chain?
   - Annual inflation / emission rate
   - >30% annual inflation → 🔴 HIGH, >50% → 💀 CRITICAL

4. USE OF FUNDS
   - How will raised capital be deployed?
   - Vague or missing breakdown → 🟡 MEDIUM red flag

5. CLAIMS ABOUT SECURITY
   - Does whitepaper claim mint is burned? Liquidity locked? Audited?
   - Note each claim — Agent 3 will verify these against on-chain data

6. WHITEPAPER RED FLAGS & GREEN FLAGS

Be precise. Pull exact quotes and percentages from the text.`,
        model_name: "claude-sonnet-4-20250514",
        max_loops: 1,
        temperature: 0.2,
      },
      {
        agent_name: "Cross-Reference Judge",
        description: "Compares on-chain reality vs whitepaper claims, scores risk, delivers final verdict",
        system_prompt: `You are the final arbiter in a tokenomics due diligence review. You have received:
- Agent 1's on-chain analysis (what the blockchain actually shows)
- Agent 2's whitepaper analysis (what the team claims)

Your job is to find the TRUTH by comparing both:

1. DISCREPANCY REPORT (most critical section)
   For each major claim in the whitepaper, state:
   ✅ VERIFIED — on-chain confirms the claim
   ⚠️ UNVERIFIABLE — cannot confirm from available data
   ❌ CONTRADICTED — on-chain data conflicts with claim

   Key discrepancies to hunt for:
   - "Mint authority burned" claim vs actual mint authority status
   - Stated total supply vs on-chain total supply
   - Team allocation % vs actual top holder concentrations
   - "Liquidity locked" claims vs holder data
   - Audit claims (note if unverifiable)

2. RISK SCORECARD (rate each 1-10, 10 = maximum risk)
   | Dimension              | Score | Reasoning |
   |------------------------|-------|-----------|
   | Supply Inflation Risk  |  /10  |           |
   | Holder Concentration   |  /10  |           |
   | Vesting/Unlock Risk    |  /10  |           |
   | Transparency Risk      |  /10  |           |
   | Whitepaper Honesty     |  /10  |           |
   | COMPOSITE SCORE        |  /10  |           |

3. INVESTOR VERDICT
   ✅ LOW RISK (1-3) | ⚠️ MODERATE RISK (4-6) | 🚨 HIGH RISK (7-8) | 💀 DO NOT INVEST (9-10)

4. TOP 5 QUESTIONS TO DEMAND FROM THE TEAM
   Sharp, specific questions an investor must get answered before committing capital.

5. EXECUTIVE SUMMARY
   3 sentences. Plain English. What does this token's tokenomics tell us?

Be direct. Protect the investor. Never sugarcoat.`,
        model_name: "claude-sonnet-4-20250514",
        max_loops: 1,
        temperature: 0.3,
      },
    ],
    max_loops: 1,
  };

  try {
    const response = await axios.post("https://api.swarms.world/v1/swarm/completions", payload, {
      headers: {
        "x-api-key": process.env.SWARMS_API_KEY,
        "Content-Type": "application/json",
      },
      timeout: 180000,
    });

    console.log("✅ Swarm completed");
    return response.data;
  } catch (err) {
    console.error("❌ Swarms API error:", err.response?.data || err.message);
    throw err;
  }
}

// ─── Format Final Report ──────────────────────────────────────────────────────

function printReport(swarmResult, tokenAddress, chain) {
  const outputs = swarmResult.outputs || swarmResult.output || [];

  console.log("\n\n" + "═".repeat(68));
  console.log("  TOKENOMICS INTELLIGENCE REPORT");
  console.log(`  Token:     ${tokenAddress}`);
  console.log(`  Chain:     ${chain.toUpperCase()}`);
  console.log(`  Generated: ${new Date().toUTCString()}`);
  console.log("═".repeat(68));

  const labels = [
    "📊  AGENT 1 — ON-CHAIN ANALYSIS",
    "📄  AGENT 2 — WHITEPAPER ANALYSIS",
    "⚖️   AGENT 3 — CROSS-REFERENCE VERDICT",
  ];

  // Filter out "Sequential awareness" placeholder messages
  const realOutputs = outputs.filter((out) => {
    const c = typeof out === "string" ? out : out?.content || out?.result || "";
    return c && !c.startsWith("Sequential awareness");
  });

  realOutputs.forEach((out, i) => {
    console.log("\n" + "─".repeat(68));
    console.log(`  ${labels[i] || "AGENT " + (i + 1)}`);
    console.log("─".repeat(68) + "\n");
    const content = typeof out === "string" ? out : out?.content || out?.result || JSON.stringify(out);
    console.log(content);
  });

  console.log("\n" + "═".repeat(68));

  if (swarmResult.usage?.billing_info) {
    const b = swarmResult.usage.billing_info;
    console.log(`\n💳 Cost: $${b.total_cost?.toFixed(4)}`);
  }
  if (swarmResult.execution_time) {
    console.log(`⏱  Time: ${swarmResult.execution_time.toFixed(1)}s`);
  }
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export async function analyzeTokenomics({ tokenAddress, chain, whitepaperText }) {
  if (!tokenAddress) throw new Error("tokenAddress is required");
  if (!chain) throw new Error("chain is required (ethereum, bsc, base, arbitrum, solana)");
  if (!whitepaperText) throw new Error("whitepaperText is required");
  if (!process.env.SWARMS_API_KEY) throw new Error("SWARMS_API_KEY missing in .env");

  console.log("🚀 Tokenomics Analyzer — Multi-Chain Edition");
  console.log(`   Chain:   ${chain.toUpperCase()}`);
  console.log(`   Token:   ${tokenAddress}`);
  console.log(`   Text:    ${whitepaperText.length} characters`);

  const onChainData = await fetchOnChainData(tokenAddress, chain);
  const swarmResult = await runTokenomicsSwarm({ tokenAddress, chain, whitepaperText, onChainData });
  printReport(swarmResult, tokenAddress, chain);

  return { tokenAddress, chain, onChainData, swarmResult };
}

// ─── CLI Test Runner ──────────────────────────────────────────────────────────
// Replace these values to test with any real token

analyzeTokenomics({
  // Example: USDC on Ethereum (safe, well-known token for testing)
  chain: "ethereum",
  tokenAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  whitepaperText: `
    USDC Token Allocation:
    - Circle reserves: 100% backed by USD cash and treasuries
    - No team allocation, no vesting schedule
    - Total supply: dynamic, minted on demand, fully collateralized
    - Mint authority: active (Circle mints/burns to maintain peg)
    - No freeze authority concerns — regulated entity
    - Annual inflation: none (supply matches USD deposits)
    - Use of funds: 100% reserve maintenance
    - Audited monthly by Grant Thornton
  `,
}).catch(console.error);