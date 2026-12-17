"""Bounded text extraction from user-selected PDF pages; no OCR or execution."""

from io import BytesIO

from pypdf import PdfReader

from app.preprocessing import MAX_SOURCE


def pdf_pages(content: bytes) -> list[str]:
    """Extract selectable text from an unencrypted PDF within upload limits."""
    if len(content) > 25_000_000:
        raise ValueError("This PDF is over the 25 MB upload limit.")
    if not content.startswith(b"%PDF-"):
        raise ValueError("The uploaded file does not have a valid PDF header. Re-save it as a PDF and try again.")
    try:
        reader = PdfReader(BytesIO(content), strict=False)
    except Exception as exc:
        raise ValueError("This PDF could not be opened. It may be damaged or use an unsupported PDF format; re-save it and try again.") from exc
    if reader.is_encrypted:
        raise ValueError("This PDF is password-protected. Remove its password and upload it again.")
    try:
        page_count = len(reader.pages)
    except Exception as exc:
        raise ValueError("The PDF page structure could not be read. Re-save the PDF and try again.") from exc
    if page_count > 100:
        raise ValueError(f"This PDF has {page_count} pages; the upload limit is 100 pages.")
    pages = []
    for number, page in enumerate(reader.pages, 1):
        try:
            text = page.extract_text() or ""
        except Exception as exc:
            raise ValueError(
                f"Could not extract text from PDF page {number}. Re-save that page or run OCR, then upload again."
            ) from exc
        if len(text) > MAX_SOURCE:
            raise ValueError(f"PDF page {number} contains too much text to process.")
        pages.append(text)
    if not any(page.strip() for page in pages):
        raise ValueError("No selectable text was found. This PDF appears to be scanned; run OCR before uploading.")
    return pages
