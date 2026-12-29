"""Curated & extensible multi-asset market universe for FinPulse OS.

Spans US Equities & ETFs, Indonesian IDX Blue-Chips, and Crypto/Macro proxies
with zero-API-key reproducibility via Yahoo Finance, plus helpers to classify
and onboard any user-requested global symbol cleanly.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class AssetSpec:
    symbol: str
    name: str
    asset_class: str
    exchange: str
    currency: str
    annualization_days: int
    benchmark_symbol: str


UNIVERSE: tuple[AssetSpec, ...] = (
    # US Equities & ETFs (10)
    AssetSpec("SPY", "SPDR S&P 500 ETF Trust", "US Equities & ETFs", "NYSE Arca", "USD", 252, "SPY"),
    AssetSpec("QQQ", "Invesco QQQ Trust (Nasdaq-100)", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("IWM", "iShares Russell 2000 ETF", "US Equities & ETFs", "NYSE Arca", "USD", 252, "SPY"),
    AssetSpec("AAPL", "Apple Inc.", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("MSFT", "Microsoft Corporation", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("NVDA", "NVIDIA Corporation", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("AMZN", "Amazon.com, Inc.", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("GOOGL", "Alphabet Inc.", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("META", "Meta Platforms, Inc.", "US Equities & ETFs", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("JPM", "JPMorgan Chase & Co.", "US Equities & ETFs", "NYSE", "USD", 252, "SPY"),
    # Indonesian IDX Blue-Chips (8)
    AssetSpec("^JKSE", "IDX Composite Index (IHSG)", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("BBCA.JK", "Bank Central Asia Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("BBRI.JK", "Bank Rakyat Indonesia Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("BMRI.JK", "Bank Mandiri (Persero) Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("TLKM.JK", "Telkom Indonesia (Persero) Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("ASII.JK", "Astra International Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("ICBP.JK", "Indofood CBP Sukses Makmur Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    AssetSpec("UNVR.JK", "Unilever Indonesia Tbk", "IDX Blue-Chips", "IDX", "IDR", 252, "^JKSE"),
    # Crypto & Macro Proxies (7)
    AssetSpec("BTC-USD", "Bitcoin USD", "Crypto & Macro", "CRYPTO", "USD", 365, "BTC-USD"),
    AssetSpec("ETH-USD", "Ethereum USD", "Crypto & Macro", "CRYPTO", "USD", 365, "BTC-USD"),
    AssetSpec("GLD", "SPDR Gold Shares", "Crypto & Macro", "NYSE Arca", "USD", 252, "SPY"),
    AssetSpec("TLT", "iShares 20+ Year Treasury Bond ETF", "Crypto & Macro", "NASDAQ", "USD", 252, "SPY"),
    AssetSpec("USO", "United States Oil Fund", "Crypto & Macro", "NYSE Arca", "USD", 252, "SPY"),
    AssetSpec("^VIX", "CBOE Volatility Index", "Crypto & Macro", "CBOE", "USD", 252, "SPY"),
    AssetSpec("USDIDR=X", "USD / IDR Exchange Rate", "Crypto & Macro", "FX", "IDR", 252, "SPY"),
)

UNIVERSE_BY_SYMBOL: dict[str, AssetSpec] = {asset.symbol: asset for asset in UNIVERSE}
DEFAULT_SYMBOLS: list[str] = [asset.symbol for asset in UNIVERSE]
CORE_SYMBOL_SET: frozenset[str] = frozenset(DEFAULT_SYMBOLS)

# Offline-safe popular expansion suggestions for instant discovery in "+ Add Ticker"
POPULAR_SUGGESTIONS: tuple[dict[str, str], ...] = (
    {"symbol": "TSLA", "name": "Tesla, Inc.", "exchange": "NASDAQ", "asset_class": "US Equities & ETFs", "currency": "USD"},
    {"symbol": "AMD", "name": "Advanced Micro Devices, Inc.", "exchange": "NASDAQ", "asset_class": "US Equities & ETFs", "currency": "USD"},
    {"symbol": "AVGO", "name": "Broadcom Inc.", "exchange": "NASDAQ", "asset_class": "US Equities & ETFs", "currency": "USD"},
    {"symbol": "NFLX", "name": "Netflix, Inc.", "exchange": "NASDAQ", "asset_class": "US Equities & ETFs", "currency": "USD"},
    {"symbol": "VOO", "name": "Vanguard S&P 500 ETF", "exchange": "NYSE Arca", "asset_class": "US Equities & ETFs", "currency": "USD"},
    {"symbol": "BBNI.JK", "name": "Bank Negara Indonesia Tbk", "exchange": "IDX", "asset_class": "IDX Blue-Chips", "currency": "IDR"},
    {"symbol": "ADRO.JK", "name": "Alamtri Resources Indonesia Tbk", "exchange": "IDX", "asset_class": "IDX Blue-Chips", "currency": "IDR"},
    {"symbol": "GOTO.JK", "name": "GoTo Gojek Tokopedia Tbk", "exchange": "IDX", "asset_class": "IDX Blue-Chips", "currency": "IDR"},
    {"symbol": "SOL-USD", "name": "Solana USD", "exchange": "CRYPTO", "asset_class": "Crypto & Macro", "currency": "USD"},
    {"symbol": "EURUSD=X", "name": "EUR / USD Exchange Rate", "exchange": "FX", "asset_class": "Crypto & Macro", "currency": "USD"},
)


def is_index_symbol(symbol: str) -> bool:
    """Return True for market indices quoted in points rather than currency units."""
    return symbol.startswith("^")


def infer_asset_spec(symbol: str, info: dict[str, Any] | None = None) -> AssetSpec:
    """Build a canonical AssetSpec from Yahoo Finance metadata or symbol conventions."""
    sym = symbol.strip().upper()
    if sym in UNIVERSE_BY_SYMBOL:
        return UNIVERSE_BY_SYMBOL[sym]

    meta = info or {}
    quote_type = str(meta.get("quoteType") or "").upper()
    raw_exchange = str(meta.get("exchange") or meta.get("fullExchangeName") or "").strip()
    currency = str(meta.get("currency") or "").upper().strip()
    name = str(meta.get("shortName") or meta.get("longName") or sym).strip()

    is_crypto = quote_type == "CRYPTOCURRENCY" or sym.endswith("-USD") or sym.endswith("-USDT")
    is_fx = quote_type == "CURRENCY" or sym.endswith("=X")
    is_idx = sym.endswith(".JK") or raw_exchange.upper() in {"JKT", "IDX"}

    if is_idx:
        asset_class = "IDX Blue-Chips"
        exchange = "IDX"
        currency = currency or "IDR"
        annualization_days = 252
        benchmark_symbol = "^JKSE"
    elif is_crypto:
        asset_class = "Crypto & Macro"
        exchange = "CRYPTO"
        currency = currency or "USD"
        annualization_days = 365
        benchmark_symbol = "BTC-USD"
    elif is_fx or sym.startswith("^"):
        asset_class = "Crypto & Macro"
        exchange = raw_exchange or ("FX" if is_fx else "INDEX")
        currency = currency or ("IDR" if "IDR" in sym else "USD")
        annualization_days = 252
        benchmark_symbol = "SPY"
    elif currency in ("", "USD") and raw_exchange.upper() in {
        "",
        "NMS",
        "NGM",
        "NCM",
        "NYQ",
        "PCX",
        "ASE",
        "BTS",
        "NASDAQ",
        "NYSE",
        "NYSE ARCA",
    }:
        asset_class = "US Equities & ETFs"
        exchange_map = {
            "NMS": "NASDAQ",
            "NGM": "NASDAQ",
            "NCM": "NASDAQ",
            "NYQ": "NYSE",
            "PCX": "NYSE Arca",
            "ASE": "NYSE American",
        }
        exchange = exchange_map.get(raw_exchange.upper(), raw_exchange or "US")
        currency = "USD"
        annualization_days = 252
        benchmark_symbol = "SPY"
    else:
        asset_class = "Global Equities"
        exchange = raw_exchange or "GLOBAL"
        currency = currency or "USD"
        annualization_days = 252
        benchmark_symbol = "SPY"

    return AssetSpec(
        symbol=sym,
        name=name[:80],
        asset_class=asset_class,
        exchange=exchange[:24],
        currency=currency[:8],
        annualization_days=annualization_days,
        benchmark_symbol=benchmark_symbol,
    )
