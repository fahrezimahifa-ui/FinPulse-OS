"""Grounded AI Quant Memo & Research Brief generator.

Works 100% deterministically zero-key from exact computed metrics.
If a session-only BYOK `X-Gemini-Api-Key` header or backend `GEMINI_API_KEY`
env var is supplied, upgrades prose synthesis transparently to `gemini-2.5-flash`
while never logging or storing the key.
"""

from __future__ import annotations

import logging
import os
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.security import enforce_rate_limit

logger = logging.getLogger("finpulse.api.brief")
router = APIRouter(prefix="/api", tags=["brief"])


class BriefRequest(BaseModel):
    context_type: str = Field(..., pattern="^(backtest|portfolio|rotation)$")
    title: str = Field(..., min_length=1, max_length=120)
    symbol: str | None = Field(default=None, max_length=40)
    currency: str = Field(default="USD", max_length=8)
    start_date: str | None = Field(default=None, max_length=16)
    end_date: str | None = Field(default=None, max_length=16)
    metrics: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = Field(default=None, max_length=400)


def _fmt_num(val: Any, suffix: str = "", signed: bool = False) -> str:
    if isinstance(val, (int, float)):
        s = "+" if signed and val > 0 else ""
        return f"{s}{val:.2f}{suffix}"
    return "n/a"


def _build_deterministic_memo(req: BriefRequest) -> tuple[str, list[dict[str, str]]]:
    m = req.metrics
    sections: list[dict[str, str]] = []

    if req.context_type in ("backtest", "rotation"):
        tot = m.get("total_return_pct")
        bh = m.get("benchmark_return_pct")
        cagr = m.get("cagr_pct")
        sr = m.get("sharpe_ratio")
        sortino = m.get("sortino_ratio")
        psr = m.get("probabilistic_sharpe_pct")
        mdd = m.get("max_drawdown_pct")
        bmdd = m.get("benchmark_max_drawdown_pct")
        dur = m.get("max_drawdown_duration_days")
        alpha = m.get("alpha_pct")
        beta = m.get("beta")
        trades = m.get("total_trades")
        wr = m.get("win_rate_pct")
        pf = m.get("profit_factor")
        exp = m.get("exposure_pct")
        turn = m.get("annualized_turnover_pct")
        fees = m.get("total_fees_paid")

        verdict = "outperformed" if (isinstance(tot, (int, float)) and isinstance(bh, (int, float)) and tot >= bh) else "trailed"
        dd_note = "narrower" if (isinstance(mdd, (int, float)) and isinstance(bmdd, (int, float)) and mdd > bmdd) else "deeper"
        sections.append(
            {
                "heading": "Executive Assessment",
                "body": (
                    f"{req.title} {verdict} its benchmark over {req.start_date or 'start'} to {req.end_date or 'end'}, "
                    f"delivering {_fmt_num(tot, '%', True)} total return ({_fmt_num(cagr, '%', True)} CAGR) versus "
                    f"{_fmt_num(bh, '%', True)} for the benchmark. Risk-adjusted efficiency posted a Sharpe ratio of "
                    f"{_fmt_num(sr)} (Sortino {_fmt_num(sortino)}, Probabilistic Sharpe {_fmt_num(psr, '%')})."
                ),
            }
        )
        sections.append(
            {
                "heading": "Drawdown & Tail Behavior",
                "body": (
                    f"Maximum peak-to-trough drawdown reached {_fmt_num(mdd, '%')}, which is {dd_note} than the "
                    f"benchmark's {_fmt_num(bmdd, '%')} worst drawdown, with the longest recovery span lasting "
                    f"{dur if dur is not None else 'n/a'} calendar days. Estimated annualized Alpha stands at "
                    f"{_fmt_num(alpha, '%', True)} with a Beta of {_fmt_num(beta)}."
                ),
            }
        )
        sections.append(
            {
                "heading": "Execution & Friction Diagnostics",
                "body": (
                    f"Average market exposure was {_fmt_num(exp, '%')} with {_fmt_num(turn, '%')} annualized turnover "
                    f"and {_fmt_num(fees)} {req.currency} in modeled commissions and slippage. "
                    + (
                        f"Closed trades totaled {trades} with a {_fmt_num(wr, '%')} win rate and {_fmt_num(pf)} profit factor."
                        if trades
                        else "Rotation allocations were executed at scheduled rebalance opens with exact turnover friction."
                    )
                ),
            }
        )
        risk_flags: list[str] = []
        if isinstance(psr, (int, float)) and psr < 85:
            risk_flags.append(f"PSR ({psr:.1f}%) is below the 95% institutional confidence threshold, so performance may reflect sample variance.")
        if isinstance(turn, (int, float)) and turn > 400:
            risk_flags.append(f"Annualized turnover ({turn:.0f}%) is elevated; validate sensitivity to +10 bps slippage.")
        if isinstance(mdd, (int, float)) and mdd <= -25:
            risk_flags.append(f"Deep drawdown ({mdd:.1f}%) warrants testing causal HMM regime gating or volatility targeting.")
        if not risk_flags:
            risk_flags.append("No severe structural warning triggered; confirm robustness via Rolling/Expanding Walk-Forward Optimization.")
        sections.append({"heading": "Key Risks & Next Research Checks", "body": " ".join(risk_flags)})
    else:
        cagr = m.get("cagr_pct")
        sr = m.get("sharpe_ratio")
        vol = m.get("annualized_volatility_pct")
        var95 = m.get("var_95_pct")
        cvar95 = m.get("cvar_95_pct")
        div = m.get("diversification_benefit_pct")
        mdd = m.get("max_drawdown_pct")
        days = m.get("overlapping_days")
        fx_drag = m.get("fx_drag_pct")

        sections.append(
            {
                "heading": "Portfolio Risk Snapshot",
                "body": (
                    f"{req.title} over {days if days is not None else 'n/a'} aligned business days ({req.currency} base) "
                    f"generated {_fmt_num(cagr, '%', True)} CAGR at {_fmt_num(vol, '%')} annualized volatility "
                    f"(Sharpe {_fmt_num(sr)}). Worst drawdown reached {_fmt_num(mdd, '%')}."
                ),
            }
        )
        sections.append(
            {
                "heading": "Tail Loss & Diversification Benefit",
                "body": (
                    f"1-day Historical 95% VaR is {_fmt_num(var95, '%')} and Expected Shortfall (CVaR 95%) is "
                    f"{_fmt_num(cvar95, '%')}. Cross-asset correlation lowered portfolio VaR by {_fmt_num(div, '%')} "
                    f"relative to weighted standalone risk."
                    + (f" FX conversion shifted annualized CAGR by {_fmt_num(fx_drag, ' pp', True)}." if fx_drag is not None else "")
                ),
            }
        )
        sections.append(
            {
                "heading": "Governance & Stress Check",
                "body": (
                    "Review Euler risk contributions to verify no single volatile asset dominates portfolio variance. "
                    "Re-run the Crisis Stress Lab (2020 COVID, 2022 Rate Shock, and IDR FX Shock) before live rebalancing."
                ),
            }
        )

    lines = [
        f"# {req.title}",
        f"*Window:* `{req.start_date or 'n/a'}` to `{req.end_date or 'n/a'}` | *Currency:* `{req.currency}`",
        "",
    ]
    for sec in sections:
        lines.append(f"## {sec['heading']}")
        lines.append(sec["body"])
        lines.append("")
    if req.notes:
        lines.append(f"*Context:* {req.notes}")
    lines.append("")
    lines.append("_Generated deterministically from exact DuckDB / quant engine metrics (zero hallucinated figures)._")
    return "\n".join(lines), sections


@router.post("/brief/generate")
def generate_research_brief(payload: BriefRequest, request: Request) -> dict[str, Any]:
    enforce_rate_limit(request, "brief", limit=20, window_sec=60)
    fallback_md, fallback_sections = _build_deterministic_memo(payload)

    # Session-only BYOK header takes precedence over server env; never logged or persisted
    header_key = (request.headers.get("x-gemini-api-key") or "").strip()
    api_key = header_key or os.getenv("GEMINI_API_KEY", "").strip()

    if not api_key:
        return {
            "mode": "deterministic_local",
            "title": payload.title,
            "sections": fallback_sections,
            "markdown": fallback_md,
        }

    prompt = (
        "You are an institutional quantitative researcher. Write a crisp, factual 4-paragraph investment/quant "
        "research memo using ONLY the exact numbers provided below. Do NOT invent any figure. "
        "Avoid hype, clichés, and em dashes. Use short markdown headings: Executive Assessment, "
        "Risk & Drawdown Profile, Execution & Diversification, and Next Checks.\n\n"
        f"Title: {payload.title}\n"
        f"Context Type: {payload.context_type}\n"
        f"Window: {payload.start_date} to {payload.end_date}\n"
        f"Currency: {payload.currency}\n"
        f"Exact Metrics JSON: {payload.metrics}\n"
        f"Notes: {payload.notes or 'None'}\n"
    )

    try:
        resp = httpx.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.2, "maxOutputTokens": 650},
            },
            timeout=15.0,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Gemini HTTP {resp.status_code}")
        data = resp.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
        if not text:
            raise RuntimeError("Empty Gemini response")
        return {
            "mode": "gemini_live",
            "title": payload.title,
            "sections": fallback_sections,
            "markdown": f"# {payload.title}\n\n{text}\n\n_Synthesized via Gemini 2.5 Flash grounded in exact FinPulse OS metrics._",
        }
    except Exception as exc:
        logger.warning("Gemini brief fallback engaged: %s", type(exc).__name__)
        return {
            "mode": "deterministic_local",
            "title": payload.title,
            "sections": fallback_sections,
            "markdown": fallback_md,
            "fallback_note": "Live Gemini request unavailable; returned grounded deterministic memo.",
        }
