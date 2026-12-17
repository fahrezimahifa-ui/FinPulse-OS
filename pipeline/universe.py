"""Curated multi-asset market universe for FinPulse OS.

Spans US Equities & ETFs, Indonesian IDX Blue-Chips, and Crypto/Macro proxies
with zero-API-key reproducibility via Yahoo Finance.
"""

from __future__ import annotations

from dataclasses import dataclass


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
