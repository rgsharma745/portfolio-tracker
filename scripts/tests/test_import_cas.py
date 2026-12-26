"""Focused tests for CAMS statement mapping and idempotent writes."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from lib.jobs import JobError
from casparser.enums import CASFileType, FileType
from tools import import_cas


def transaction(*, amount: str = "100", units: str = "10") -> SimpleNamespace:
    return SimpleNamespace(
        date=date(2025, 1, 2),
        type="PURCHASE",
        description="Systematic investment",
        amount=Decimal(amount),
        units=Decimal(units),
        nav=Decimal("10"),
        balance=Decimal("10"),
    )


def scheme(
    name: str = "Index Fund",
    *,
    code: str | None = "12345",
    close: str = "12",
    transactions: list[Any] | None = None,
) -> SimpleNamespace:
    return SimpleNamespace(
        scheme=name,
        amfi=code,
        isin=None,
        close=Decimal(close),
        valuation=SimpleNamespace(cost=Decimal("120")),
        transactions=transactions or [transaction()],
    )


def statement(*folios: tuple[str, list[Any]]) -> SimpleNamespace:
    return SimpleNamespace(
        folios=[SimpleNamespace(folio=folio, PAN=None, schemes=schemes) for folio, schemes in folios]
    )


PORTFOLIOS = [
    {"id": "p1", "owner_id": "owner", "name": "Me", "is_active": True},
    {"id": "p2", "owner_id": "owner", "name": "Wife", "is_active": True},
]


def test_prepare_import_maps_folios_and_reconciles_matching_manual_holding() -> None:
    holdings = [
        {
            "id": "holding-1",
            "portfolio_id": "p1",
            "scheme_code": "12345",
            "scheme_name": "Index Fund",
            "folio": None,
        }
    ]

    transactions, positions, mapping = import_cas.prepare_import(
        statement(("folio-1", [scheme()])), PORTFOLIOS, holdings, "Me"
    )

    assert mapping == {"folio-1": "p1"}
    assert positions == [
        {
            "portfolio_id": "p1",
            "scheme_code": "12345",
            "scheme_name": "Index Fund",
            "folio": "folio-1",
            "units": "12",
            "invested": "120",
            "id": "holding-1",
        }
    ]
    assert transactions[0]["portfolio_id"] == "p1"
    assert transactions[0]["folio"] == "folio-1"
    assert transactions[0]["amount"] == "100"


def test_repeated_identical_statement_rows_get_stable_distinct_source_keys() -> None:
    data = statement(("folio-1", [scheme(transactions=[transaction(), transaction()])]))

    first, _, _ = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")
    second, _, _ = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")

    assert [row["source_key"] for row in first] == [row["source_key"] for row in second]
    assert len({row["source_key"] for row in first}) == 2


def test_prepare_import_maps_all_folios_to_one_selected_portfolio() -> None:
    data = statement(("folio-1", [scheme()]), ("folio-2", [scheme("Other Fund")]))

    _, _, mapping = import_cas.prepare_import(data, PORTFOLIOS, [], "Wife")

    assert mapping == {"folio-1": "p2", "folio-2": "p2"}


def test_prepare_import_removes_whitespace_from_folio_numbers() -> None:
    data = statement((" 12 34\t 56 ", [scheme()]))

    transactions, positions, mapping = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")

    assert mapping == {"123456": "p1"}
    assert transactions[0]["folio"] == "123456"
    assert positions[0]["folio"] == "123456"


def test_prepare_import_prompts_once_for_the_whole_statement(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    prompts: list[str] = []
    monkeypatch.setattr(import_cas.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda prompt: prompts.append(prompt) or "2")
    data = statement(("folio-1", [scheme()]), ("folio-2", [scheme("Other Fund")]))

    _, _, mapping = import_cas.prepare_import(data, PORTFOLIOS, [], None)

    assert prompts == ["Portfolio number: "]
    assert mapping == {"folio-1": "p2", "folio-2": "p2"}


def test_prepare_import_requires_portfolio_for_non_interactive_multiple_portfolios(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(import_cas.sys.stdin, "isatty", lambda: False)
    data = statement(("folio-1", [scheme()]))
    with pytest.raises(JobError, match="Choose a portfolio"):
        import_cas.prepare_import(data, PORTFOLIOS, [], None)


def test_prepare_import_includes_zero_unit_folios() -> None:
    data = statement(
        (
            "open-folio",
            [scheme(), scheme("Zero Unit Fund", close="0", transactions=[transaction(units="0")])],
        ),
        ("closed-folio", [scheme("Closed Fund", close="0")]),
    )

    transactions, positions, mapping = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")

    assert mapping == {"open-folio": "p1", "closed-folio": "p1"}
    assert [row["folio"] for row in transactions] == ["open-folio", "open-folio", "closed-folio"]
    assert [(row["units"], row["invested"]) for row in positions] == [("12", "120"), ("0", "0"), ("0", "0")]
    assert import_cas.prepare_import(data, PORTFOLIOS, [], "Me")[0] == transactions


def test_prepare_import_excludes_only_requested_transaction_types() -> None:
    rows = [transaction() for _ in range(5)]
    for row, kind in zip(rows, ("STT_TAX", "STAMP_DUTY_TAX", "MISC", "TDS_TAX", "REDEMPTION"), strict=True):
        row.type = kind
    data = statement(("folio-1", [scheme(close="0", transactions=rows)]))

    transactions, _, _ = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")

    assert [row["transaction_type"] for row in transactions] == ["TDS_TAX", "REDEMPTION"]


def printed(kind: str, amount: str, day: int = 2) -> SimpleNamespace:
    units = None if kind == "STAMP_DUTY_TAX" else Decimal("10")
    return SimpleNamespace(date=date(2025, 1, day), type=kind, description=kind, amount=Decimal(amount),
                           units=units, nav=units, balance=units)


@pytest.mark.parametrize(("rows", "duties", "left_out"), [
    # One purchase, then two on a day with each duty after its purchase.
    ([printed("PURCHASE_SIP", "1999.90"), printed("STAMP_DUTY_TAX", "0.10"),
      printed("PURCHASE", "4999.75", 3), printed("STAMP_DUTY_TAX", "0.25", 3),
      printed("SWITCH_IN", "999.95", 3), printed("STAMP_DUTY_TAX", "0.05", 3)], ["0.10", "0.25", "0.05"], 0),
    # Both duties after both purchases.
    ([printed("PURCHASE", "4999.75"), printed("PURCHASE", "1999.90"),
      printed("STAMP_DUTY_TAX", "0.25"), printed("STAMP_DUTY_TAX", "0.10")], ["0.25", "0.10"], 0),
    # Which purchase paid it is not certain, so it is left out and counted.
    ([printed("PURCHASE", "4999.75"), printed("PURCHASE", "50"), printed("STAMP_DUTY_TAX", "0.25")],
     [None, None], 1),
    # Duty on another day, on a sale, or refunded is never added to a purchase.
    ([printed("PURCHASE", "100"), printed("STAMP_DUTY_TAX", "0.25", 3), printed("REDEMPTION", "-100", 4),
      printed("STAMP_DUTY_TAX", "-0.25")], [None, None], 1),
])
def test_stamp_duty_is_saved_on_its_purchase(rows: list[Any], duties: list[str | None], left_out: int) -> None:
    data = statement(("folio-1", [scheme(transactions=rows)]))
    transactions, _, _ = import_cas.prepare_import(data, PORTFOLIOS, [], "Me")
    assert [row["stamp_duty"] for row in transactions] == duties
    assert import_cas.stamp_duties_left_out(data, transactions) == left_out


def test_stamp_duty_keeps_the_amount_and_source_key_of_rows_already_imported() -> None:
    purchase = printed("PURCHASE", "1999.90")
    before, after = (
        import_cas.prepare_import(statement(("f", [scheme(transactions=rows)])), PORTFOLIOS, [], "Me")[0][0]
        for rows in ([purchase], [purchase, printed("STAMP_DUTY_TAX", "0.10")])
    )
    assert after == {**before, "stamp_duty": "0.10"}


@pytest.mark.parametrize(("cost", "units", "expected"), [
    ("50000", "10", 0), ("50001", "10", 0), ("49990", "10", 1),
    ("40000", "12", 0),  # Two units have no purchase here, so the cost cannot be checked.
])
def test_preview_counts_positions_whose_cost_still_differs(cost: str, units: str, expected: int) -> None:
    fund = scheme(close=units, transactions=[printed("PURCHASE", "49997.50"), printed("STAMP_DUTY_TAX", "2.50")])
    fund.valuation.cost = Decimal(cost)
    transactions, positions, _ = import_cas.prepare_import(statement(("f", [fund])), PORTFOLIOS, [], "Me")
    assert import_cas.cost_mismatches(transactions, positions) == expected


def test_prepare_import_rejects_two_folios_claiming_one_manual_holding() -> None:
    data = statement(("folio-1", [scheme()]), ("folio-2", [scheme()]))
    holdings = [{
        "id": "holding-1", "portfolio_id": "p1", "scheme_code": "12345",
        "scheme_name": "Index Fund", "folio": None,
    }]
    with pytest.raises(JobError, match="assign its folio first"):
        import_cas.prepare_import(data, PORTFOLIOS, holdings, "Me")


def test_prepare_import_reconciles_a_tracked_closed_position() -> None:
    redemption = transaction(amount="120", units="-12")
    redemption.type = "REDEMPTION"
    closed = scheme(close="0", transactions=[redemption])
    closed.valuation.cost = None
    data = statement(("folio-1", [closed]))
    holdings = [{
        "id": "holding-1", "portfolio_id": "p1", "scheme_code": "12345",
        "scheme_name": "Index Fund", "folio": "folio-1",
    }]

    transactions, positions, mapping = import_cas.prepare_import(data, PORTFOLIOS, holdings, "Me")

    assert mapping == {"folio-1": "p1"}
    assert [row["transaction_type"] for row in transactions] == ["REDEMPTION"]
    assert [(row["id"], row["units"], row["invested"]) for row in positions] == [("holding-1", "0", "0")]


def test_prepare_import_rejects_duplicate_matching_positions() -> None:
    data = statement(("folio-1", [scheme(), scheme()]))
    with pytest.raises(JobError, match="duplicate fund positions"):
        import_cas.prepare_import(data, PORTFOLIOS, [], "Me")


def test_prepare_import_matches_by_scheme_code_only_and_preserves_scheme_name() -> None:
    data = statement(("folio-1", [scheme(name="CAS Long Scheme Name", code="12345")]))
    holdings = [
        {
            "id": "holding-1",
            "portfolio_id": "p1",
            "scheme_code": "12345",
            "scheme_name": "My Custom Name",
            "folio": "folio-1",
        },
        {
            "id": "holding-2",
            "portfolio_id": "p1",
            "scheme_code": None,
            "scheme_name": "CAS Long Scheme Name",
            "folio": "folio-2",
        },
    ]

    _, positions, _ = import_cas.prepare_import(data, PORTFOLIOS, holdings, "Me")

    assert positions[0]["id"] == "holding-1"
    assert positions[0]["scheme_name"] == "My Custom Name"


def test_prepare_import_does_not_match_by_scheme_name_without_scheme_code() -> None:
    data = statement(("folio-1", [scheme(name="Index Fund", code="12345")]))
    holdings = [{
        "id": "holding-1",
        "portfolio_id": "p1",
        "scheme_code": None,
        "scheme_name": "Index Fund",
        "folio": "folio-1",
    }]

    _, positions, _ = import_cas.prepare_import(data, PORTFOLIOS, holdings, "Me")

    assert "id" not in positions[0]
    assert positions[0]["scheme_name"] == "Index Fund"


class FakeDatabase:
    def __init__(self, status_codes: list[int] | None = None, *, saved: list[dict[str, Any]] | None = None):
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.status_codes = iter(status_codes or [])
        self.saved = saved or []

    def request(self, method: str, path: str, **kwargs: Any) -> SimpleNamespace:
        self.calls.append((method, path, kwargs))
        if method == "GET":
            return SimpleNamespace(status_code=200, json=lambda: self.saved)
        return SimpleNamespace(status_code=next(self.status_codes, 201))


def test_write_rows_upserts_transactions_then_patches_and_inserts_positions() -> None:
    db = FakeDatabase()
    import_cas.write_rows(
        db,
        "owner",
        [{"source_key": "a" * 64, "portfolio_id": "p1"}],
        [
            {"id": "existing", "portfolio_id": "p1", "scheme_name": "Custom Name", "units": "12"},
            {"portfolio_id": "p2", "scheme_name": "New Fund", "units": "5"},
        ],
    )

    assert [call[:2] for call in db.calls] == [
        ("POST", "/rest/v1/mf_transactions"),
        ("PATCH", "/rest/v1/mf_holdings"),
        ("POST", "/rest/v1/mf_holdings"),
    ]
    assert db.calls[0][2]["params"] == {"on_conflict": "owner_id,source_key"}
    assert db.calls[0][2]["json"][0]["owner_id"] == "owner"
    assert db.calls[1][2]["params"] == {"id": "eq.existing"}
    assert "owner_id" not in db.calls[1][2]["json"]
    assert "scheme_name" not in db.calls[1][2]["json"]
    assert db.calls[2][2]["json"]["owner_id"] == "owner"
    assert db.calls[2][2]["json"]["scheme_name"] == "New Fund"


def switch_rows(*descriptions: str) -> list[dict[str, Any]]:
    rows = []
    for description in descriptions:
        row = transaction(units="-10")
        row.type = "SWITCH_OUT"
        row.description = description
        rows.append(row)
    return import_cas.prepare_import(
        statement(("folio-1", [scheme(transactions=rows)])), PORTFOLIOS, [], "Me"
    )[0]


def test_description_spacing_preserves_keys_and_repeat_count() -> None:
    first = switch_rows("Switch out", " Switch  out ")
    second = switch_rows("Switch\nout", "Switch out")
    assert [r["source_key"] for r in first] == [r["source_key"] for r in second]
    assert len({r["source_key"] for r in first}) == 2
    assert first[1]["description"] == " Switch  out "


def test_legacy_keys_are_reused_once_after_reserving_exact_matches() -> None:
    rows = switch_rows("Switch out", "Switch out", "Switch out", "Another switch")
    legacy = dict(rows[0], source_key="a" * 64, description="Switch  out", amount=100.0)
    db = FakeDatabase(saved=[legacy, rows[1].copy()])
    expected = [legacy["source_key"], *(r["source_key"] for r in rows[1:])]
    import_cas.check_transaction_portfolios(db, "owner", rows)
    assert db.calls[0][2]["params"]["owner_id"] == "eq.owner"
    import_cas.write_rows(db, "owner", rows, [])
    assert [r["source_key"] for r in db.calls[1][2]["json"]] == expected


def test_a_row_saved_under_another_type_is_updated_not_added_again() -> None:
    rows = switch_rows("Purchase Reversed", "Switch out")
    rows[0]["transaction_type"] = "REVERSAL"
    relabelled = dict(rows[0], source_key="c" * 64, transaction_type="REDEMPTION")
    db = FakeDatabase(saved=[relabelled, rows[1].copy()])
    expected = ["c" * 64, rows[1]["source_key"]]
    import_cas.check_transaction_portfolios(db, "owner", rows)
    assert [row["source_key"] for row in rows] == expected
    assert rows[0]["transaction_type"] == "REVERSAL"


def test_the_same_type_is_matched_before_another_type() -> None:
    rows = switch_rows("Purchase Reversed")
    same = dict(rows[0], source_key="d" * 64)
    other = dict(rows[0], source_key="e" * 64, transaction_type="REDEMPTION")
    import_cas.check_transaction_portfolios(FakeDatabase(saved=[same, other]), "owner", rows)
    assert rows[0]["source_key"] == "d" * 64


@pytest.mark.parametrize("legacy", [False, True])
def test_preview_checks_existing_portfolio_assignments(legacy: bool) -> None:
    rows = switch_rows("Switch out")
    saved = dict(rows[0], portfolio_id="p2")
    if legacy:
        saved.update(source_key="b" * 64, description="Switch  out")
    db = FakeDatabase(saved=[saved])
    with pytest.raises(JobError, match="already assigned to another portfolio"):
        import_cas.check_transaction_portfolios(db, "owner", rows)
    assert [call[0] for call in db.calls] == ["GET"]


def test_write_rows_stops_before_holdings_if_a_portfolio_conflict_is_detected_on_write() -> None:
    db = FakeDatabase([409])
    with pytest.raises(JobError, match="already assigned to another portfolio"):
        import_cas.write_rows(
            db, "owner", [{"source_key": "a" * 64, "portfolio_id": "p2"}], [{"portfolio_id": "p2"}]
        )
    assert [call[1] for call in db.calls] == ["/rest/v1/mf_transactions"]


def test_write_rows_reports_database_failure_as_retryable() -> None:
    db = FakeDatabase([500])
    with pytest.raises(JobError, match="re-running is safe"):
        import_cas.write_rows(db, "owner", [{"source_key": "a" * 64}], [])


def test_input_pdf_rejects_non_pdf_and_oversized_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    text = tmp_path / "statement.txt"
    text.write_text("not a pdf")
    with pytest.raises(JobError, match="existing PDF"):
        import_cas.input_pdf(text)

    pdf = tmp_path / "statement.pdf"
    pdf.write_bytes(b"%PDF")
    assert import_cas.input_pdf(pdf) == pdf.resolve()
    monkeypatch.setattr(import_cas, "MAX_PDF_BYTES", 3)
    pdf.write_bytes(b"four")
    with pytest.raises(JobError, match="100 MB"):
        import_cas.input_pdf(pdf)


def test_parse_statement_accepts_only_warning_free_cams_detailed_data(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pdf = tmp_path / "statement.pdf"
    pdf.write_bytes(b"%PDF")
    data = SimpleNamespace(
        file_type=FileType.CAMS,
        cas_type=CASFileType.DETAILED,
        parse_warnings=[],
        folios=[SimpleNamespace(schemes=[scheme()])],
    )
    monkeypatch.setattr(import_cas, "read_cas_pdf", lambda *_args: data)

    assert import_cas.parse_statement(pdf, "secret") is data

    for field, value, message in (
        ("file_type", FileType.KFINTECH, "Only original CAMS"),
        ("cas_type", CASFileType.SUMMARY, "detailed statement"),
        ("parse_warnings", ["reconciliation mismatch"], "reconciliation warnings"),
    ):
        monkeypatch.setattr(data, field, value)
        with pytest.raises(JobError, match=message):
            import_cas.parse_statement(pdf, "secret")
        monkeypatch.setattr(data, field, getattr(SimpleNamespace(
            file_type=FileType.CAMS,
            cas_type=CASFileType.DETAILED,
            parse_warnings=[],
        ), field))


def test_parse_statement_refuses_missing_cost_basis_before_any_write(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    pdf = tmp_path / "statement.pdf"
    pdf.write_bytes(b"%PDF")
    data = SimpleNamespace(
        file_type=FileType.CAMS,
        cas_type=CASFileType.DETAILED,
        parse_warnings=[],
        folios=[SimpleNamespace(schemes=[scheme()])],
    )
    data.folios[0].schemes[0].valuation.cost = None
    monkeypatch.setattr(import_cas, "read_cas_pdf", lambda *_args: data)

    with pytest.raises(JobError, match="no reported cost basis"):
        import_cas.parse_statement(pdf, "secret")


def test_cli_is_preview_only_by_default_and_requires_typed_confirmation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    pdf = tmp_path / "statement.pdf"
    pdf.write_bytes(b"%PDF")
    parsed = statement(("folio-1", [scheme()]))
    portfolios = [PORTFOLIOS[0]]
    db = FakeDatabase()
    db.url = "https://example.supabase.co"
    monkeypatch.setattr(import_cas, "input_pdf", lambda _path: pdf)
    monkeypatch.setattr(import_cas, "getpass", lambda _prompt: "local-password")
    monkeypatch.setattr(import_cas, "parse_statement", lambda _path, _password: parsed)
    monkeypatch.setattr(import_cas, "_database", lambda: db)
    monkeypatch.setattr(
        import_cas,
        "_api_rows",
        lambda _db, table, **filters: portfolios if table == "portfolios" else [],
    )
    monkeypatch.setattr(import_cas.sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda _prompt: "CANCEL")

    assert import_cas.main([str(pdf)]) == 0
    assert all(call[0] == "GET" for call in db.calls)
    assert "Preview only. Nothing written." in capsys.readouterr().out

    assert import_cas.main([str(pdf), "--apply"]) == 1
    assert all(call[0] == "GET" for call in db.calls)
    assert "Cancelled. Nothing written." in capsys.readouterr().out

    monkeypatch.setattr("builtins.input", lambda _prompt: "IMPORT")
    assert import_cas.main([str(pdf), "--apply"]) == 0
    assert [call[1] for call in db.calls if call[0] != "GET"] == [
        "/rest/v1/mf_transactions",
        "/rest/v1/mf_holdings",
    ]


def test_cli_reports_request_failure_without_exposing_exception_details(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    pdf = tmp_path / "statement.pdf"
    pdf.write_bytes(b"%PDF")
    monkeypatch.setattr(import_cas, "getpass", lambda _prompt: "")
    monkeypatch.setattr(import_cas, "parse_statement", lambda *_args: statement())
    monkeypatch.setattr(import_cas, "_database", FakeDatabase)

    def fail_request(*_args: object) -> None:
        raise import_cas.RequestException("private request details")

    monkeypatch.setattr(import_cas, "_api_rows", fail_request)

    assert import_cas.main([str(pdf)]) == 1
    assert capsys.readouterr().err == "import_cas: Supabase request failed; check connectivity and retry\n"
