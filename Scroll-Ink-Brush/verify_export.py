"""Decode a real-data test export without allocating a 750-megapixel image."""
from hashlib import sha256
from io import BytesIO
from json import loads
from pathlib import Path
from struct import unpack_from
from subprocess import check_output
from zipfile import ZipFile
import zlib


def read_tiles(tiff, width, height):
    assert tiff[:4] == b'II*\0'
    pos, = unpack_from("<I", tiff, 4)
    n, = unpack_from("<H", tiff, pos)
    tags = {}
    for j in range(n):
        base = pos + 2 + 12 * j
        tag, kind, size, off = unpack_from("<HHII", tiff, base)
        assert kind in (3, 4)
        data = unpack_from("<" + str(size) + ("H" if kind == 3 else "I"),
                           tiff, base + 8 if size == 1 else off)
        tags[tag] = data if size > 1 else data[0]
    assert unpack_from("<I", tiff, pos + 2 + 12*n) == (0,)
    assert (tags[256], tags[257]) == (width, height)
    assert (tags[258], tags[259], tags[262], tags[277], tags[284]) == (8, 8, 1, 1, 1)
    assert (tags[322], tags[323]) == (1024, 1024)
    assert len(tags[324]) == len(tags[325]) == ((width+1023)//1024) * ((height+1023)//1024)
    for i, (start, length) in enumerate(zip(tags[324], tags[325])):
        chunk = tiff[start:start+length]
        assert len(chunk) == length
        yield i, chunk


def decode(tiff, ink):
    empty = bytes(1024**2)
    seen_blank = None
    for i, chunk in read_tiles(tiff, 31200, 24080):
        if i != 7*31+7:
            if chunk != seen_blank:
                assert zlib.decompress(chunk) == empty
                seen_blank = chunk
            continue
        actual = zlib.decompress(chunk)
        assert len(actual) == 1024**2
        box = bytearray(empty)
        for row in range(222, 431):
            box[row*1024+648:row*1024+885] = bytes([255])*237
        if ink:
            assert sha256(actual).hexdigest() == "2b856872181e7e58800f08e9c601875eec86822f6b483cc9d5f4a1d5f0dcb612"
            assert actual.count(255) == 42548
            assert all(a == 0 or a == b == 255 for a, b in zip(actual, box))
        else:
            assert actual == box


def verify(data):
    with ZipFile(BytesIO(data)) as z:
        assert z.testzip() is None
        prefix = "20260108000000-w041_2026010816"
        assert set(z.namelist()) == {prefix + "/annotation.json"} | {
            f"{prefix}/{prefix}_{kind}.tif" for kind in ["inklabels", "supervision_mask"]}
        info = loads(z.read(prefix + "/annotation.json"))
        assert info["origin_yx"] == [7168, 7168] and info["shape_yx"] == [24080, 31200]
        assert info["supervised"] == 237 * 209 and info["positive"] == 42548
        assert len(set(file["name"] for file in info["files"])) == 2
        for file in info["files"]:
            raw = z.read(file["name"])
            assert sha256(raw).hexdigest() == file["sha256"]
            decode(raw, file["name"].endswith("_inklabels.tif"))
        print("ZIP, TIFFs and sidecar verified. Test region at native origin (7816, 7390).")
        print("49,533 pixels selected by fixture, 42,548 positive. All other pixels absent from supervision.")


if __name__ == "__main__":
    verify(check_output(["node", str(Path(__file__).with_name("selftest.cjs")), "--test-zip"]))
