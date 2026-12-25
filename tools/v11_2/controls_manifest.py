"""Code-pinned cryptographic digests for all 30 deterministic `StewardCastle` control runs.

Binds `docs/v11.2/steward_castle_cache.json` and freshly computed control runs to exact
`CANONICAL_RULES_SHA256`, LF-normalized `eridu/bots.py` SHA-256 (matching `eridu/runner.py:85`), and canonical full-record SHA-256.
"""

from __future__ import annotations

TRUSTED_BOTS_PY_SHA256: str = '97354f1fdd66c9704d7a0f523f3ce3d7bccbdd67a4cd310f2ec9cfbdff8b56a8'

# Key: (n_seats, seed, days) -> exact canonical control record SHA-256
TRUSTED_STEWARD_CASTLE_BY_KEY: dict[tuple[int, str, int], str] = {
    (1, '1', 100): 'f273cde79b4343acad95d05083f9b1e3ac2d4ff1a9cd30698c0d90140777e913',
    (1, '2', 100): 'bacfe52c0d3f3d8680e2b3245738ed3be20c8fb4d63054215203a6799d8942bd',
    (1, '3', 100): 'ff1d3bf50c7a23a0c49da1d543ac2311c77db7be5a39a18fafd6f4a1553b55aa',
    (1, '4', 100): '2f5171631c611fa28506e1c5bbfc583fc6056d0353ad74ccbdd466561fb9d973',
    (1, '5', 100): 'aa992e66d955ac4916d08d00de6dfd04fff56d38974bc73594ba1919072733d4',
    (2, '1', 100): '3a443e7ec5e83c3f8e87bacb9fe8bdf61d5a38c5f6e6985912cfc885ab9289cc',
    (2, '2', 100): '583513cdad699e0176bda6e7eea6282df7792af397ab86a42daa37f4be76f9ce',
    (2, '3', 100): '6cbd8c291e2fdee4a725f58caeab32b6a1478aa2bfacad52d4d909828f784cb3',
    (2, '4', 100): 'a3cc81d92af28259a79a9f8a41bb17ce04ee497d330a3de16f269d04ec1e1bcf',
    (2, '5', 100): '0eff6bbfe3c16aad66e83dc2ce8927ec8923c0b92bd036d6bb5be46c8fcec867',
    (3, '1', 100): '97ee7ad1d1ef87fd9b970f04f458af026a5ed58a574b9dcff41a5e3d4f135236',
    (3, '2', 100): '1654536e1ea9c5ddf95df6bc007816238cc45d8f80fcad747b39f0921c720a6f',
    (3, '3', 100): 'a58f16e9dd7aee9a166fd377943332f2b39c8f2fb7151c1db1ccacdb692594c4',
    (3, '4', 100): '044c7bd6fbbd077f936a3f386774854a4a1a6d81263818d96f6dd04abcdf0db5',
    (3, '5', 100): '8335354a3b101fed14f0fad7adb3c17b6f88d5ce545ab3e75b19152dc1e11236',
    (5, '1', 100): '93aac594cef4f4146024be72861bbea1bd966595dfff2118c73d2d62b1b1af2e',
    (5, '2', 100): '09c3d3698a98614da5fd1d32e1271240c59baf9fc4efecbbc2a985c55f931b23',
    (5, '3', 100): '961ea8bad0ecc03421e87781384fe29d927df81776cdad03aa3d5816f8199987',
    (5, '4', 100): '630095691f20f49f160e2cde20a5d0a33358b643a6f90b12806859ed119248f2',
    (5, '5', 100): 'ad6ef1d3181b6350b9fc8d3e9c02c4713a710a267071b06b3098322a525354d6',
    (10, '1', 100): '53b48a032e81b807036a26e1a3e85820a9e9984790f0671428a96d3e74c8bc42',
    (10, '2', 100): '5d1dc2c8684efa516d6cf6e5d557c162df1880118ddc0f93318251b6a3528b55',
    (10, '3', 100): '099c3f22beea7abb9a3b565a7dc2f98e4100ff2354a6b0227840f4c74ce50370',
    (10, '4', 100): '44ff2ff02b5689a326cb931bd5a24d255ec64fdf55b801a07e4ada4863d85f39',
    (10, '5', 100): '249ef501f17536898151d5163ec8f00837c82fb9c014b6d82245d262b4d6cb40',
    (20, '1', 100): 'c7804e5c35f0d257f5f8818575af89c2782bf588f1c58d4f29d8f56223620057',
    (20, '2', 100): '6f19c0f7d81728b8cba6c025b2ee4482edc8c0273adfdea31044b54317aac710',
    (20, '3', 100): '89abbd5fa4737051ce4aaebe50e1662ab5f5431049d0a7b3b29f721cf63cef55',
    (20, '4', 100): 'c4362238042861176a6f2f220784f8db483e4a0cba1a5094ce755fc600018064',
    (20, '5', 100): '99cce8dc38f6abadc2e7403039f8028d73b2a040e5bbe0108c77b51b2b70cd82',
}
