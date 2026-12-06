# %% [markdown]
# ### Lap times from Jolpica
#
# Downloads the lap times of a season from the [Jolpica F1 API](https://api.jolpi.ca/) (the maintained successor of Ergast) and writes one `<round> - Laps.csv` per race, in the format of `data/csv/seasons/<year>/<round> - <name>/R - Laps.csv`:
# `entryId,lap,time,position`. Copy the files you want into the right race folder.
#
# Set `SEASON` in `constants.py` and, optionally, `ROUNDS` below to download only some races. The API must be running, because driver names are mapped to entries through it.

# %%
import time

from constants import *
from functions import *

# %%
JOLPICA_URL = "https://api.jolpi.ca/ergast/f1"
PAGE_SIZE = 100  # Maximum allowed by Jolpica
ROUNDS: list[int] | None = None  # e.g. [1, 2]. None downloads the whole season

os.makedirs(OUTPUT_PATH, exist_ok=True)


# %%
def jolpica(path: str, offset: int = 0) -> dict:
    # Jolpica rate-limits bursts, so we go slowly
    time.sleep(0.5)
    return make_api_call(f"{JOLPICA_URL}/{path}.json?limit={PAGE_SIZE}&offset={offset}")["MRData"]


drivers = {
    d["driverId"]: f"{d['givenName']} {d['familyName']}"
    for d in jolpica(f"{SEASON}/drivers")["DriverTable"]["Drivers"]
}
rounds = ROUNDS or [
    int(r["round"]) for r in jolpica(f"{SEASON}")["RaceTable"]["Races"]
]
entry_cache: dict[str, str] = {}


def entry_of(driver_id: str) -> str:
    if driver_id not in entry_cache:
        entry_cache[driver_id] = find_entry_id(drivers[driver_id])
    return entry_cache[driver_id]


# %%
for round_number in rounds:
    rows, offset = [], 0

    while True:
        data = jolpica(f"{SEASON}/{round_number}/laps", offset)
        races = data["RaceTable"]["Races"]

        for lap in races[0]["Laps"] if races else []:
            for timing in lap["Timings"]:
                rows.append(
                    {
                        "entryId": entry_of(timing["driverId"]),
                        "lap": int(lap["number"]),
                        "time": convert_to_milliseconds(timing["time"]),
                        "position": int(timing["position"]),
                    }
                )

        offset += PAGE_SIZE
        if offset >= int(data["total"]):
            break

    if not rows:
        print(f"[WARN]: No lap times for round {round_number}")
        continue

    df = pd.DataFrame(rows).sort_values(["entryId", "lap"])
    download_df(df, f"{str(round_number).zfill(2)} - Laps")
    print(f"✅ Round {round_number}: {len(df)} laps")
