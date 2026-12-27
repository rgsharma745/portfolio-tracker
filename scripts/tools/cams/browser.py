"""Replay the top-level CAMS Angular Material form with Playwright."""

from __future__ import annotations

import logging
import os
import platform
import re
import shutil
import time
from collections.abc import Callable, Iterable
from contextlib import suppress
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

from lib.jobs import JobError

if TYPE_CHECKING:
    from playwright.sync_api import Dialog, Locator, Response

HOST = "www.camsonline.com"
URL = f"https://{HOST}/Investors/Statements/Consolidated-Account-Statement"
SESSION_PATH = "/api/v1/camsonline"
STEP_TIMEOUT = 60_000
"""Milliseconds for each step on the form. A small server can need over 20 seconds to draw the page
and close the announcement, which counts towards the step it interrupts."""
RETENTION = 7 * 86400
CONFIRMATION_SECONDS = 45
SHOWN_LIMIT = 300
logger = logging.getLogger(__name__)
BLOCK_TEXT = re.compile(
    r"verify (that )?you are (a )?human|access denied|request blocked|automated (access|requests)|"
    r"unusual traffic|solve (the )?captcha|complete (the )?captcha|just a moment|attention required|"
    r"too many requests|verify your identity|i.m not a robot|"
    r"enter (the |your )?otp",
    re.I,
)
BLOCK_SELECTOR = (
    'iframe[src*="recaptcha"]:not(.grecaptcha-badge iframe), '
    'iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], #challenge-form'
)


class Blocked(JobError):
    """CAMS showed a challenge or refused access. Never retried or worked around."""


class Unconfirmed(JobError):
    """CAMS answered the submitted form with something other than the confirmation. The message
    quotes CAMS, so it must not reach a public log."""

    def __init__(self, shown: str):
        super().__init__(f"CAMS did not confirm the request. It said: {shown}" if shown
                         else "CAMS did not confirm the request and showed no message.")


def readable(lines: Iterable[str], settings: dict[str, str]) -> str:
    """What CAMS showed, as one short line without the private values typed into the form."""
    text = " ".join(" ".join(lines).split())
    for key, name in (("CAMS_EMAIL", "{email}"), ("CAMS_PAN", "{pan}"), ("CAMS_PDF_PASSWORD", "{password}")):
        if value := settings.get(key):
            text = re.sub(re.escape(value), name, text, flags=re.I)
    return text if len(text) <= SHOWN_LIMIT else text[:SHOWN_LIMIT].rstrip() + "…"


def confirmation_pattern(template: str, email: str) -> re.Pattern[str]:
    text = re.escape(" ".join(template.split())).replace(r"\ ", r"\s+")
    domain = re.escape(email.rpartition("@")[2])
    address = rf"(?:{re.escape(email)}|(?:x{{3,}}|\*{{3,}})@{domain})"
    text = text.replace(r"\{email\}", address).replace(r"\{reference\}", r"[a-z0-9][a-z0-9/-]*")
    return re.compile(rf"^\s*{text}\s*$", re.I)


def expire(state: Path) -> None:
    for folder in state.glob("failure-*"):
        if folder.is_dir() and not folder.is_symlink() and folder.stat().st_mtime < time.time() - RETENTION:
            shutil.rmtree(folder)
    profile = state / "chrome-profile"
    if profile.exists() and profile.stat().st_mtime < time.time() - RETENTION:
        shutil.rmtree(profile)


def _validate_browser_settings(settings: dict[str, str]) -> tuple[int, str]:
    try:
        slow_mo = int(settings.get("CAMS_SLOW_MO_MS") or "0")
    except ValueError:
        raise JobError("CAMS_SLOW_MO_MS must be a nonnegative integer") from None
    if slow_mo < 0:
        raise JobError("CAMS_SLOW_MO_MS must be a nonnegative integer")

    channel = settings.get("CAMS_BROWSER", "chrome")
    if channel not in {"chrome", "chromium", "chromium-headless"}:
        raise JobError("CAMS_BROWSER must be chrome, chromium or chromium-headless")
    if channel == "chrome" and platform.system() == "Linux" and platform.machine() in {"aarch64", "arm64"}:
        raise JobError("Linux ARM64 requires CAMS_BROWSER=chromium or chromium-headless and playwright install chromium")
    return slow_mo, channel


def _launch_context(playwright: Any, profile: Path, channel: str, slow_mo: int, error_cls: type[Exception], timeout_cls: type[Exception]) -> Any:
    headless = channel == "chromium-headless"
    for attempt in (1, 2):
        logger.info("Launching %s (attempt %d/2, timeout 30s).", channel, attempt)
        started = time.monotonic()
        try:
            # An explicit chromium channel selects full Chromium instead of Headless Shell.
            context = playwright.chromium.launch_persistent_context(
                str(profile), channel=None if headless else channel, headless=headless,
                timeout=30_000, locale="en-US", slow_mo=slow_mo,
                viewport={"width": 1440, "height": 950}, accept_downloads=False,
            )
        except error_cls as exc:
            _check_installation(channel, str(exc).casefold())
            reason = "timed out" if isinstance(exc, timeout_cls) else "failed"
            logger.warning("%s launch %s after %.1fs.", channel, reason, time.monotonic() - started)
            if attempt == 2:
                raise JobError(f"{channel} startup {reason} on the second attempt. Check available memory and the browser profile.") from None
            logger.info("Retrying browser startup in 2s.")
            time.sleep(2)
        else:
            logger.info("%s started in %.1fs.", channel, time.monotonic() - started)
            return context


def _check_installation(channel: str, details: str) -> None:
    if any(text in details for text in ("xserver", "x server", "$display")):
        raise JobError("Headed browser has no X display. On Linux, run the request with xvfb-run -a.") from None
    if any(text in details for text in ("doesn't exist", "not found at", "executable not found")):
        install = "install Chrome Stable" if channel == "chrome" else "run python -m playwright install chromium"
        raise JobError(f"Browser executable unavailable for CAMS_BROWSER={channel}. Please {install}.") from None
    if "missing dependencies" in details or "shared libraries" in details:
        raise JobError("Browser libraries are missing. Run python -m playwright install-deps chromium on Linux.") from None


def _set_picker_date(page: Any, control: Callable, expect: Any, index: int, value: date) -> None:
    toggles = page.locator("form mat-datepicker-toggle button").filter(visible=True)
    toggles.nth(index).click()
    calendar = page.locator("mat-calendar").filter(visible=True)
    control(calendar.get_by_role("button", name="Choose month and year"), calendar.locator(".mat-calendar-period-button")).click()
    year = calendar.get_by_text(str(value.year), exact=True).filter(visible=True)
    for _ in range(12):
        expect(calendar.locator("mat-multi-year-view")).to_be_visible()
        if year.count():
            year.click()
            break
        first = calendar.locator("mat-multi-year-view .mat-calendar-body-cell-content").first
        first_year = first.inner_text()
        direction = "previous" if value.year < int(first_year) else "next"
        calendar.locator(f".mat-calendar-{direction}-button").click()
        expect(first).not_to_have_text(first_year)
    else:
        raise JobError("Requested year is outside the CAMS date picker range")
    expect(calendar.locator("mat-year-view")).to_be_visible()
    month = re.compile(rf"^\s*{value.strftime('%b')}\s*$", re.I)
    calendar.locator("mat-year-view .mat-calendar-body-cell-content").filter(has_text=month).click()
    expect(calendar.locator("mat-month-view")).to_be_visible()
    calendar.locator("mat-month-view .mat-calendar-body-cell-content").filter(has_text=re.compile(rf"^\s*{value.day}\s*$")).click()
    expect(calendar).to_be_hidden()


def _starts_session(request: Any) -> bool:
    url = urlsplit(request.url)
    return request.method == "POST" and url.hostname == HOST and url.path == SESSION_PATH


def _fill_private_fields(page: Any, control: Callable, expect: Any, settings: dict[str, str]) -> None:
    password = settings["CAMS_PDF_PASSWORD"]
    filled = []
    for label, selector, value in [
        ("Email", "#mat-input-0", settings["CAMS_EMAIL"]),
        ("PAN", "#mat-input-1", settings["CAMS_PAN"]),
        ("Password", "#password", password),
        ("Confirm Password", "#confirmPassword", password),
    ]:
        field = control(page.get_by_role("textbox", name=label, exact=True).or_(
            page.get_by_label(label, exact=True)
        ), page.locator(selector))
        field.fill("")
        field.press_sequentially(value)
        if label == "Email":
            # Leaving the email makes CAMS issue the session ID that the request must carry.
            with page.expect_request(_starts_session, timeout=STEP_TIMEOUT) as session:
                field.press("Tab")
            response = session.value.response()
            if response is None or not response.ok:
                raise JobError("CAMS did not start a session for the request. Nothing was submitted.")
            response.finished()
            logger.info("CAMS answered the session request.")
        else:
            field.press("Tab")
        wanted = re.compile(f"^{re.escape(value)}$", re.I) if label == "PAN" else value
        expect(field).to_have_value(wanted)
        filled.append((field, wanted))
    # CAMS resets the whole form when it refuses the session.
    for field, wanted in filled:
        try:
            expect(field).to_have_value(wanted, timeout=5000)
        except AssertionError:
            raise JobError("CAMS cleared the form before it was submitted. Nothing was submitted.") from None


def _submit_and_confirm(
    page: Any,
    submit: Any,
    block: Any,
    expect: Any,
    timeout_error: type[Exception],
    assert_allowed: Callable[[], None],
    settings: dict[str, str],
    before_submit: Callable[[], None],
) -> None:
    pattern = confirmation_pattern(settings["CAMS_CONFIRMATION_TEXT"], settings["CAMS_EMAIL"])
    confirmation = page.get_by_text(pattern).filter(visible=True)
    expect(confirmation).to_have_count(0)
    logger.info("Submitting the request once and waiting for confirmation.")
    confirmed_in_alert = False
    unexpected_dialog = False
    shown: dict[str, None] = {}  # Ordered, without repeats.

    def page_lines() -> list[str]:
        return [line.strip() for line in page.locator("body").inner_text().splitlines() if line.strip()]

    def on_dialog(dialog: Dialog) -> None:
        nonlocal confirmed_in_alert, unexpected_dialog
        confirmed_in_alert = dialog.type == "alert" and bool(pattern.fullmatch(dialog.message))
        if not confirmed_in_alert:
            unexpected_dialog = True
            shown[dialog.message] = None
        dialog.dismiss()

    page.on("dialog", on_dialog)
    before = set(page_lines())
    before_submit()
    submit.click()
    deadline = time.monotonic() + CONFIRMATION_SECONDS
    answered = False
    while not (answered or confirmed_in_alert or unexpected_dialog) and time.monotonic() < deadline:
        # In short steps, because a message may disappear again long before the deadline.
        with suppress(timeout_error):
            shown.update(dict.fromkeys(line for line in page_lines() if line not in before))
            confirmation.or_(block).first.wait_for(timeout=1000)
            answered = True
    assert_allowed()
    # Asked again: what ended the wait may have been a block notice that has gone since.
    confirmed = confirmed_in_alert or (answered and confirmation.count() > 0)
    if unexpected_dialog or not confirmed:
        raise Unconfirmed(readable(shown, settings))


class _AccessGuard:
    """Notices when CAMS shows a challenge, refuses access or leaves its own site."""

    def __init__(self, page: Any):
        self.page = page
        self.block = page.get_by_text(BLOCK_TEXT).or_(page.locator(BLOCK_SELECTOR)).filter(visible=True)
        self.navigation_blocked = False
        page.on("response", self._remember_response)

    def _remember_response(self, response: Response) -> None:
        if urlsplit(response.url).hostname == HOST and response.status in (401, 403, 429):
            self.navigation_blocked = True

    def assert_unblocked(self) -> None:
        if self.navigation_blocked or self.block.count():
            raise Blocked("CAMS presented CAPTCHA or blocked access. Stop and review manually.")

    def assert_allowed(self) -> None:
        self.assert_unblocked()
        if urlsplit(self.page.url).netloc != HOST or not self.page.url.startswith("https://"):
            raise JobError("CAMS navigated away from its expected HTTPS origin")


def request_statement(
    state: Path, settings: dict[str, str], start: date, end: date, dry_run: bool,
    before_submit: Callable[[], None],
) -> None:
    try:
        from playwright.sync_api import Error, TimeoutError, expect, sync_playwright
    except ModuleNotFoundError:
        raise JobError("Playwright is missing from this environment. Run uv sync --locked --group cams from scripts/.") from None

    slow_mo, channel = _validate_browser_settings(settings)
    profile = state / "chrome-profile"
    profile.mkdir(mode=0o700, exist_ok=True)
    artifacts = state / f"failure-{time.time_ns()}"
    trace_path = artifacts / "trace.zip"
    logger.info("Starting Playwright.")
    with sync_playwright() as playwright:
        context = _launch_context(playwright, profile, channel, slow_mo, Error, TimeoutError)
        page = context.pages[0] if context.pages else context.new_page()
        page.set_default_timeout(STEP_TIMEOUT)
        expect.set_options(timeout=STEP_TIMEOUT)
        trace_active = True
        artifacts.mkdir(mode=0o700)
        context.tracing.start(screenshots=False, snapshots=False, sources=False)
        stage = "open CAMS"
        guard = _AccessGuard(page)

        def control(primary: Locator, fallback: Locator) -> Locator:
            guard.assert_allowed()
            primary.or_(fallback).filter(visible=True).first.wait_for()
            return primary.filter(visible=True).first if primary.filter(visible=True).count() else fallback.first

        def radio(label: str, selector: str) -> None:
            named = page.locator("mat-radio-button").filter(has_text=re.compile(label, re.I)).locator("label")
            control(named, page.locator(selector)).click()

        try:
            logger.info("Loading the CAMS mailback form (timeout 60s).")
            page.goto(URL, wait_until="domcontentloaded", timeout=STEP_TIMEOUT)
            logger.info("CAMS document loaded. Checking for access restrictions.")
            guard.assert_allowed()
            announcement = page.locator("mat-dialog-container app-camsterms").filter(
                has=page.locator("img.navi_banner")
            )

            def dismiss_announcement() -> None:
                guard.assert_allowed()
                announcement.locator(".colsebanner").click()
                logger.info("Closed the CAMS announcement.")

            # The banner loads asynchronously and its close icon has no button role.
            page.add_locator_handler(announcement, dismiss_announcement)
            # Recorder IDs are fallbacks. Angular Material can renumber them across builds.
            logger.info("Selecting the Detailed statement and setting the date range.")
            stage = "select Detailed"
            radio(r"^\s*Detailed\b", "#mat-radio-3 label")
            stage = "select the custom date range"
            radio(r"specific (date )?(period|range)|date range|custom period", "#mat-radio-11 label")
            stage = "set the start date"
            _set_picker_date(page, control, expect, 0, start)
            stage = "set the end date"
            _set_picker_date(page, control, expect, 1, end)
            stage = "include zero-balance folios"
            radio(r"^\s*With zero balance\b", "#mat-radio-5 label")
            # Tracing records Playwright call arguments. End the trace before typing secrets.
            context.tracing.stop(path=trace_path)
            trace_active = False
            logger.info("Filling the private request fields.")
            stage = "fill statement form"
            _fill_private_fields(page, control, expect, settings)
            stage = "check Submit"
            submit = control(page.get_by_role("button", name="Submit", exact=True), page.locator("form div.form-group > button:first-child"))
            submit.click(trial=True)
            guard.assert_allowed()
            if not dry_run:
                stage = "submit once and wait for confirmation"
                _submit_and_confirm(page, submit, guard.block, expect, TimeoutError, guard.assert_allowed, settings, before_submit)
        except (Error, AssertionError, JobError, ValueError) as exc:
            with suppress(Error):
                page.screenshot(path=artifacts / "screen.png", mask=[page.locator("input,textarea,[contenteditable]")])
            if trace_active:
                with suppress(Error):
                    context.tracing.stop(path=trace_path)
            guard.assert_unblocked()
            if isinstance(exc, JobError):
                raise
            raise JobError(f"CAMS browser failed at step '{stage}'. See the private failure folder.") from None
        else:
            shutil.rmtree(artifacts)
        finally:
            context.close()
            os.utime(profile)
