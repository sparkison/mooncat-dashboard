import pytest
from app import details, store, sync
from app.db import Database
from test_core import product

PAGE = """<script>MetafieldReviews = null
MetafieldReviews = {"rating":{"scale_min":"1.0","scale_max":"5.0","value":"4.884966283"},"rating_count":2521};
var a = {"sku":"MC-1","barcode":"810065566867","x":1}, b = {"barcode":"810065566867"}</script>
<div class="tab active" data-content="details"> <div>
 <p>application: top it off with <a href="/x">MATTE</a>&nbsp;for a smooth finish.</p><p>size: 12ml</p></div></div>
<div class="tab" data-content="ingredients"><div><p>Butyl Acetate, Silica</p></div></div>"""


def test_parse():
    assert details.parse(PAGE) == {
        "barcode": "00810065566867", "rating": 4.88, "reviews": 2521,
        "application": "top it off with MATTE for a smooth finish.", "ingredients": "Butyl Acetate, Silica",
    }
    assert details.parse(PAGE + '"barcode":"850017608238"')["barcode"] is None  # which one is it?
    assert set(details.parse("<html>").values()) == {None, 0}


@pytest.fixture
def crawl(tmp_path, monkeypatch):
    db = Database(tmp_path / "t.db")
    db.save_products([product(), product(2, "Raven"), product(3, "Big Box", price="99.00")])
    s, pages, asked = sync.Sync(db), {}, []

    def curl(url):
        asked.append(url.rsplit("/", 1)[1])
        return pages.get(asked[-1], store.Response(200, "", PAGE.encode()))

    monkeypatch.setattr(store, "curl", curl)
    return s, pages, asked


def test_reads_each_page_once(crawl):
    s, pages, asked = crawl
    pages["raven"] = store.Response(404, "", b"")
    assert s.status()["details_left"] == 2  # not the boxed set
    assert [s.read_next_page() for _ in range(3)] == [sync.PAGE_PAUSE, sync.PAGE_PAUSE, 60]
    assert asked == ["raven", "night-sky"] and s.status()["details_left"] == 0
    assert s.db.barcodes() == {"00810065566867": 1}
    s.db.remember_barcode("00810065566867", 2)  # scanned and corrected by hand
    assert s.db.barcodes() == {"00810065566867": 2}


def test_backs_off(crawl):
    s, pages, asked = crawl
    pages["raven"] = store.Response(200, "", b"<html>checking your browser</html>")
    assert s.read_next_page() == sync.PAGES_RETRY and s.status()["details_left"] == 2
    pages["raven"] = store.Response(429, "7200", b"")
    assert s.read_next_page() == 7200
    assert s.read_next_page() > 7000 and len(asked) == 2  # waits without asking
    s._run("store", lambda client: pytest.fail("the catalog check must wait too"))
