"""Je profiel: naam en doelen (maandinleg, verwacht rendement, FIRE-doel, noodbuffer).

Op de server bewaard, zodat elke telefoon (en de meldingen over mijlpalen) hetzelfde doel gebruikt.
Het FIRE-doel is hetzelfde getal als bij de meldingen (`goal.fire`).
"""

from . import digest
from .store import Store

KEY = "profile"
DEFAULTS = {"name": "", "monthly": 500.0, "returnPct": 7.0, "buffer": 15000.0}


class ProfileError(Exception):
    pass


def get(store: Store) -> dict:
    return {**DEFAULTS, **(store.get_setting(KEY) or {}), "fire": digest.goal(store)}


def update(store: Store, data: dict) -> dict:
    cur = {**DEFAULTS, **(store.get_setting(KEY) or {})}
    try:
        if "name" in data:
            name = " ".join(str(data["name"]).split())[:40]
            cur["name"] = name
        if "monthly" in data:
            v = float(data["monthly"])
            if not 0 <= v <= 100_000:
                raise ProfileError("Maandinleg tussen € 0 en € 100.000.")
            cur["monthly"] = round(v, 2)
        if "returnPct" in data:
            v = float(data["returnPct"])
            if not 0 <= v <= 20:
                raise ProfileError("Verwacht rendement tussen 0% en 20% per jaar.")
            cur["returnPct"] = round(v, 1)
        if "buffer" in data:
            v = float(data["buffer"])
            if not 0 <= v <= 1_000_000:
                raise ProfileError("Noodbuffer tussen € 0 en € 1 miljoen.")
            cur["buffer"] = round(v, 2)
        if "fire" in data:
            v = float(data["fire"])
            if not 1000 <= v <= 100_000_000:
                raise ProfileError("Kies een FIRE-doel tussen € 1.000 en € 100 miljoen.")
            if round(v, 2) != digest.goal(store):
                store.set_setting(digest.GOAL_KEY, round(v, 2))
                store.set_setting("goal.step", None)  # nieuw doel: mijlpalen opnieuw beginnen
    except (TypeError, ValueError) as e:
        raise ProfileError("Een van de getallen klopt niet.") from e
    store.set_setting(KEY, cur)
    return get(store)
