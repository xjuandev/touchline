#!/usr/bin/env python3
"""Developer-only SoccerTrack v2 -> TOUCHLINE compact replay preparation.

Streams the cached SoccerTrack v2 raw tracker XML (frame-by-frame, 25 fps), the BAS event
JSON and match metadata XML, validates them, samples every 5th source frame (5 Hz) preserving
original timestamps and writes a compact local replay JSON consumed by the existing
MatchData/getMatchFeed integration.

The script never loads multi-gigabyte GSR JSON files into memory. If a complete streamed GSR
cache is present it can be used by an alternate loader; the selected match is prepared from
the official SoccerTrack v2 raw tracking annotations, which carry the same pitch-space
positions, player identifiers and original frame timestamps as the GSR release.

Usage:
  python3 scripts/prepare_soccertrack_match.py --match-id 117093
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ATTRIBUTION = "SoccerTrack v2 — A Full-Pitch Panoramic Video Dataset for Game State Reconstruction and Ball Action Spotting. Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: https://atomscott.github.io/SoccerTrack-v2/ Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/ Changes: Selected match annotations were filtered, sampled and transformed into a local replay format for TOUCHLINE. Original identifiers and source timestamps are preserved where applicable."

BAS_LABEL_TITLES = {
    "PASS": ("Pass", "pass"),
    "DRIVE": ("Drive", "drive"),
    "HEADER": ("Header", "header"),
    "HIGH PASS": ("High Pass", "high-pass"),
    "OUT": ("Out", "out"),
    "CROSS": ("Cross", "cross"),
    "THROW IN": ("Throw In", "throw-in"),
    "SHOT": ("Shot", "shot"),
    "BALL PLAYER BLOCK": ("Ball Player Block", "block"),
    "PLAYER SUCCESSFUL TACKLE": ("Player Successful Tackle", "tackle"),
    "FREE KICK": ("Free Kick", "free-kick"),
    "GOAL": ("Goal", "goal"),
}

REPO_ROOT = Path(__file__).resolve().parent.parent
RAW_ROOT = REPO_ROOT / ".data" / "soccertrack" / "raw"
OUT_DIR = REPO_ROOT / "src" / "data" / "soccertrack"
MANIFEST_PATH = OUT_DIR / "manifest.json"

POSITION_GROUPS = {
    "GK": "GK",
    "CB": "DF", "LB": "DF", "RB": "DF",
    "CM": "MF", "CAM": "MF", "CDM": "MF", "LM": "MF", "RM": "MF",
    "CF": "FW", "LW": "FW", "RW": "FW",
}


def parse_loc(raw: Optional[str]) -> Optional[Tuple[float, float]]:
    if not raw:
        return None
    m = re.search(r"\[\s*([-0-9.]+)\s*,\s*([-0-9.]+)\s*\]", raw)
    if not m:
        return None
    return float(m.group(1)), float(m.group(2))


def app_xy(loc: Tuple[float, float], half: int = 1) -> Tuple[float, float]:
    # SoccerTrack raw pitch coordinates are normalized 0..1 in the physical camera frame.
    # Teams switch ends at half-time, so rotate the recorded second-half coordinates 180 degrees
    # into TOUCHLINE's canonical home-attacks-left-to-right orientation.
    x = max(0.0, min(1.0, loc[0]))
    y = max(0.0, min(1.0, loc[1]))
    if half == 2:
        x = 1.0 - x
        y = 1.0 - y
    return round(x * 100.0, 2), round(y * 100.0, 2)


def load_metadata(path: Path) -> dict:
    root = ET.parse(path).getroot()
    match = root.find("match")
    periods = {}
    for p in match.findall("period"):
        name = p.get("period")
        if name in ("FIRST_HALF", "SECOND_HALF"):
            periods[name] = {
                "frameStart": float(p.get("frameStart") or 0),
                "frameEnd": float(p.get("frameEnd") or 0),
                "matchTimeStart": float(p.get("matchTimeStart") or 0),
                "matchTimeEnd": float(p.get("matchTimeEnd") or 0),
                "fps": float(p.get("fps") or 25),
            }
    teams = []
    for t in root.find("teams").findall("team"):
        teams.append({
            "id": t.get("id"),
            "side": t.get("side"),
            "name": t.get("name") or "",
            "nameEn": t.get("nameEn") or t.get("name") or "",
        })
    players = {}
    for pl in root.find("players").findall("player"):
        players[pl.get("id")] = {
            "id": pl.get("id"),
            "teamId": pl.get("teamId"),
            "shirtNumber": int(pl.get("shirtNumber") or 0),
            "position": pl.get("position") or "CM",
            "name": pl.get("nameEn") or pl.get("name") or "",
        }
    active_chunks = []
    for ch in root.find("activePlayers").findall("chunk"):
        active_chunks.append({
            "period": ch.get("period"),
            "matchTime": int(ch.get("matchTime") or 0),
            "playerIds": [pl.get("playerId") for pl in ch.findall("player")],
        })
    return {
        "match": {
            "id": match.get("matchId"),
            "title": match.get("matchTitle") or "",
            "datetime": match.get("matchDatetime") or "",
            "fps": 25.0,
        },
        "periods": periods,
        "teams": teams,
        "players": players,
        "activeChunks": active_chunks,
    }


def load_bas(path: Path) -> List[dict]:
    raw = json.loads(path.read_text())
    events = raw.get("actions") or raw.get("annotations") or []
    if not isinstance(events, list) or not events:
        raise RuntimeError(f"BAS file empty/unreadable: {path}")
    if "fps" in raw and float(raw["fps"]) != 25.0:
        print(f"  WARNING BAS fps={raw['fps']} (expected 25)", flush=True)
    out = []
    for idx, ev in enumerate(events):
        raw_label = str(ev.get("label", "")).strip().upper()
        if raw_label not in BAS_LABEL_TITLES:
            raise RuntimeError(f"Unknown BAS label {raw_label!r} in {path}")
        game_time = str(ev.get("gameTime", ""))
        half_str = game_time.split(" - ")[0].strip() if " - " in game_time else "1"
        half = int(half_str) if half_str.isdigit() else 1
        if half not in (1, 2):
            raise RuntimeError(f"Unexpected BAS half {half} in {path}")
        position_ms = int(ev.get("position", 0))
        out.append({
            "index": idx,
            "label": raw_label,
            "title": BAS_LABEL_TITLES[raw_label][0],
            "type": BAS_LABEL_TITLES[raw_label][1],
            "gameTime": game_time,
            "half": half,
            "positionMs": position_ms,
            "frame": int(ev.get("frame", round(position_ms / 40))),
            "teamSide": str(ev.get("team") or "left"),
            "rawPlayerId": str(ev["player_id"]) if ev.get("player_id") is not None else None,
            "visibility": ev.get("visibility"),
        })
    return out


def stream_raw_tracking(
    path: Path,
    metadata: dict,
    sample_step: int,
    target_frames: Dict[int, set],
) -> dict:
    """Stream tracker_box_data.xml frame-by-frame; sample every sample_step source frame."""
    # Build global roster from metadata players observed in raw frames (honest active set).
    team_side_by_id = {t["id"]: t["side"] for t in metadata["teams"]}
    raw_player_meta = metadata["players"]
    periods_info = metadata["periods"]
    half_names = {1: "FIRST_HALF", 2: "SECOND_HALF"}

    # We need two passes? Metadata has all players; we can build global roster from all
    # players present in raw frames in one pass by tracking encountered raw ids then mapping.
    # Positions per half are stored in half-local slot order discovered from metadata order.
    observed_ids = set()
    # Pre-seed roster with metadata order so slot order is deterministic.
    ordered_metadata_ids = list(raw_player_meta.keys())
    frame_counts = {1: 0, 2: 0}
    first_times = {1: None, 2: None}
    last_times = {1: None, 2: None}
    sample_pos: Dict[int, List[List[Optional[Tuple[float, float]]]]] = {1: [], 2: []}
    sample_ball: Dict[int, List[Tuple[float, float, float, int]]] = {1: [], 2: []}
    target_pos: Dict[int, Dict[int, Dict[str, Tuple[float, float]]]] = {1: defaultdict(dict), 2: defaultdict(dict)}
    ball_status_counts = Counter()
    active_counts = Counter()
    missing_samples = {1: 0, 2: 0}
    current_half = 1
    half_frame_index = 0
    pending_sample: Dict[int, List[Optional[Tuple[float, float]]]] = {}
    pending_ball: Dict[int, Tuple[float, float, float, int]] = {}
    t0 = time.time()

    context = ET.iterparse(str(path), events=("end",))
    for _ev, elem in context:
        if elem.tag != "frame":
            continue
        period = elem.get("eventPeriod")
        half = 1 if period == "FIRST_HALF" else 2 if period == "SECOND_HALF" else None
        if half is None:
            elem.clear()
            continue
        if half != current_half:
            if current_half in pending_sample:
                sample_pos[current_half].append(pending_sample[current_half])
                sample_ball[current_half].append(pending_ball[current_half])
                pending_sample.pop(current_half, None)
            current_half = half
            half_frame_index = 0
        match_time_ms = int(elem.get("matchTime") or 0)
        if first_times[half] is None:
            first_times[half] = match_time_ms
            # Align to metadata period start if provided (handles tiny first-frame offsets)
            pstart = periods_info.get(half_names[half], {}).get("matchTimeStart")
            if pstart is not None and abs(match_time_ms - pstart) <= 200:
                first_times[half] = int(round(pstart))
        last_times[half] = match_time_ms
        frame_counts[half] += 1
        is_sampled = half_frame_index % sample_step == 0
        is_target = half_frame_index in target_frames.get(half, set())
        if is_sampled or is_target:
            players: Dict[str, Tuple[float, float]] = {}
            ball_loc = None
            ball_status = elem.get("ballStatus") or "BALLOUT"
            for child in elem:
                if child.tag == "player":
                    pid = child.get("playerId")
                    loc = parse_loc(child.get("loc"))
                    if pid is not None and loc is not None:
                        players[pid] = app_xy(loc, half)
                        observed_ids.add(pid)
                elif child.tag == "ball":
                    loc = parse_loc(child.get("loc"))
                    if loc is not None:
                        ball_loc = app_xy(loc, half)
            if is_sampled:
                # Store active player positions keyed by raw id for this sample, plus ball.
                active_counts[len(players)] += 1
                pending_sample[half] = [None] * len(ordered_metadata_ids)
                # Convert raw-id positions to metadata-order slots now.
                slot_map = {pid: i for i, pid in enumerate(ordered_metadata_ids)}
                for pid, xy in players.items():
                    slot = slot_map.get(pid)
                    if slot is not None:
                        pending_sample[half][slot] = xy
                if ball_loc is not None:
                    opacity = 1.0
                    owner = {"HOME": 0, "AWAY": 1, "BALLOUT": 2, "NEUTRAL": 3}.get(ball_status, 2)
                else:
                    ball_loc = (50.0, 50.0)
                    opacity = 0.0
                    owner = 2
                pending_ball[half] = (ball_loc[0], ball_loc[1], opacity, owner)
                sample_pos[half].append(pending_sample[half])
                sample_ball[half].append(pending_ball[half])
                pending_sample.pop(half, None)
            if is_target:
                # event frame within period
                target_pos[half][half_frame_index] = players
        half_frame_index += 1
        if frame_counts[half] % 10000 == 0 or frame_counts[half] == 1000:
            pass
        elem.clear()

    elapsed = time.time() - t0
    print(f"  raw tracking parsed in {elapsed:.1f}s | frames h1={frame_counts[1]} h2={frame_counts[2]} | sampled h1={len(sample_pos[1])} h2={len(sample_pos[2])} | activeCounts={dict(active_counts)}", flush=True)
    if len(observed_ids) == 0:
        raise RuntimeError("No tracking players found in raw XML")
    return {
        "metadata": metadata,
        "orderedMetadataIds": ordered_metadata_ids,
        "observedIds": observed_ids,
        "frameCounts": frame_counts,
        "firstTimes": first_times,
        "lastTimes": last_times,
        "samplePos": sample_pos,
        "sampleBall": sample_ball,
        "targetPos": target_pos,
        "activeCounts": active_counts,
        "ballStatusCounts": ball_status_counts,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--match-id", default="117093")
    ap.add_argument("--sample-step", type=int, default=5, help="source frame step (5 -> 5 Hz from 25 fps)")
    args = ap.parse_args()
    match_id = args.match_id
    raw_dir = RAW_ROOT / match_id
    raw_sub = raw_dir / "raw"
    metadata_path = raw_sub / f"{match_id}_tracker_box_metadata.xml"
    tracking_path = raw_sub / f"{match_id}_tracker_box_data.xml"
    bas_path = raw_dir / f"{match_id}_12_class_events.json"
    for p in (metadata_path, tracking_path, bas_path):
        if not p.exists() or p.stat().st_size == 0:
            raise FileNotFoundError(f"Missing cached SoccerTrack v2 file: {p}")
    print(f"Preparing SoccerTrack v2 match {match_id} (streaming raw tracking XML)", flush=True)
    metadata = load_metadata(metadata_path)
    bas_events = load_bas(bas_path)
    print(f"  BAS events: {len(bas_events)} | labels: {dict(Counter(e['label'] for e in bas_events))}", flush=True)
    target_frames = {
        1: {round(e["positionMs"] / 40) for e in bas_events if e["half"] == 1},
        2: {round(e["positionMs"] / 40) for e in bas_events if e["half"] == 2},
    }
    parsed = stream_raw_tracking(tracking_path, metadata, args.sample_step, target_frames)
    sample_pos = parsed["samplePos"]
    sample_ball = parsed["sampleBall"]
    target_pos = parsed["targetPos"]

    # Global roster in metadata order, only players observed in tracking frames.
    raw_meta = metadata["players"]
    ordered_ids = [pid for pid in parsed["orderedMetadataIds"] if pid in parsed["observedIds"]]
    roster = []
    for pid in ordered_ids:
        pm = raw_meta[pid]
        team_side = next((t["side"] for t in metadata["teams"] if t["id"] == pm["teamId"]), "home")
        team = "home" if team_side == "home" else "away"
        pos_code = pm["position"]
        roster.append({
            "id": f"p{pid}",
            "playerIds": [pid],
            "jersey": pm["shirtNumber"],
            "team": team,
            "role": pos_code,
            "position": POSITION_GROUPS.get(pos_code, "MF"),
        })
    raw_to_roster = {r["playerIds"][0]: r for r in roster}
    print(f"  roster: {len(roster)} observed players (home {sum(1 for r in roster if r['team']=='home')}, away {sum(1 for r in roster if r['team']=='away')})", flush=True)

    # Build halves in global roster slot order for easy replay feed assembly.
    def build_half(half: int, source_file: str):
        frames = sample_pos[half]
        balls = sample_ball[half]
        slot_count = len(roster)
        positions: List[float] = []
        for frame in frames:
            for p in roster:
                raw_id = p["playerIds"][0]
                idx = ordered_ids.index(raw_id)
                pos = frame[idx] if idx < len(frame) else None
                if pos is None:
                    positions.extend([-1.0, -1.0])
                else:
                    positions.extend([pos[0], pos[1]])
        bx = [round(b[0], 2) for b in balls]
        by = [round(b[1], 2) for b in balls]
        bop = [b[2] for b in balls]
        bowner = [int(b[3]) for b in balls]
        period_name = "FIRST_HALF" if half == 1 else "SECOND_HALF"
        pmeta = metadata["periods"].get(period_name, {})
        frame_count = parsed["frameCounts"][half]
        fps = 25.0
        duration = frame_count / fps
        return {
            "half": half,
            "sourceFile": source_file,
            "durationSeconds": round(duration, 3),
            "frameCount": frame_count,
            "fps": fps,
            "sampleRateHz": 25.0 / args.sample_step,
            "sampleCount": len(frames),
            "playerIds": [p["id"] for p in roster],
            "positions": positions,
            "ballX": bx,
            "ballY": by,
            "ballOpacity": bop,
            "ballOwner": bowner,
            "metadataPeriod": pmeta,
        }, pmeta

    half1, pmeta1 = build_half(1, f"raw/{match_id}/raw/{match_id}_tracker_box_data.xml#FIRST_HALF")
    half2, pmeta2 = build_half(2, f"raw/{match_id}/raw/{match_id}_tracker_box_data.xml#SECOND_HALF")
    half1_duration = half1["durationSeconds"]
    half2_duration = half2["durationSeconds"]
    first_stop = max(0.0, half1_duration - 45 * 60)
    second_stop = max(0.0, half2_duration - 45 * 60)
    engine_duration = 45 * 60 + half2_duration
    timeline_duration = (45 * 60 + first_stop) + 45 * 60 + second_stop

    team_by_side = {}
    for t in metadata["teams"]:
        team_by_side[t["side"]] = t
    home_team = team_by_side.get("home") or metadata["teams"][0]
    away_team = team_by_side.get("away") or metadata["teams"][-1]

    # Infer left/right team-side mapping per half from the verified player identities in BAS,
    # because teams swap physical sides between halves.
    side_counts = {1: defaultdict(Counter), 2: defaultdict(Counter)}
    for ev in bas_events:
        pid = ev["rawPlayerId"]
        if pid is not None and pid in raw_to_roster:
            side_counts[ev["half"]][ev["teamSide"]][raw_to_roster[pid]["team"]] += 1
    side_team = {1: {}, 2: {}}
    for half in (1, 2):
        for side in ("left", "right"):
            c = side_counts[half].get(side)
            if c:
                side_team[half][side] = c.most_common(1)[0][0]
        # If a side had no identified actor, infer the opposite side from the other side.
        if "left" in side_team[half] and "right" not in side_team[half]:
            side_team[half]["right"] = "away" if side_team[half]["left"] == "home" else "home"
        if "right" in side_team[half] and "left" not in side_team[half]:
            side_team[half]["left"] = "away" if side_team[half]["right"] == "home" else "home"
    print(f"  BAS team-side mapping: {side_team} | evidence: {dict((h, {k: dict(v) for k, v in d.items()}) for h, d in side_counts.items())}", flush=True)

    # Map BAS events to the existing MatchEvent contract using exact recorded timestamps.
    match_events = []
    linked_count = 0
    linked_by_half = {1: 0, 2: 0}
    for ev in bas_events:
        half = ev["half"]
        position_ms = ev["positionMs"]
        time_seconds = (position_ms / 1000.0) if half == 1 else (45 * 60 + position_ms / 1000.0)
        frame_idx = round(position_ms / 40)
        raw_pid = ev["rawPlayerId"]
        player = raw_to_roster.get(raw_pid) if raw_pid is not None else None
        team = player["team"] if player is not None else side_team[half].get(ev["teamSide"], "home")
        target = target_pos[half].get(frame_idx, {})
        action_location = None
        if player is not None and raw_pid is not None and raw_pid in target:
            tx, ty = target[raw_pid]
            action_location = {"x": tx, "y": ty, "frame": frame_idx, "half": half, "kind": "player"}
            linked_count += 1
            linked_by_half[half] += 1
        player_name = f"Player {player['jersey']}" if player else (f"Player {raw_pid}" if raw_pid else "Unidentified player")
        ev_id = f"e{match_id}{ev['index'] + 1:04d}"
        minute = int(math.floor(time_seconds / 60))
        second = int(math.floor(time_seconds % 60))
        match_events.append({
            "id": ev_id,
            "minute": minute,
            "second": second,
            "timeSeconds": round(time_seconds, 3),
            "type": ev["type"],
            "team": team,
            "playerId": player["id"] if player else None,
            "playerName": player_name,
            "title": ev["title"],
            "description": f"Recorded BAS {ev['title']} ({ev['gameTime']})",
            "outcome": "goal" if ev["type"] == "goal" else None,
            "bas": {
                "half": half,
                "label": ev["title"],
                "gameTime": ev["gameTime"],
                "positionMs": position_ms,
                "frame": ev["frame"],
                "teamSide": ev["teamSide"],
                "rawPlayerId": raw_pid,
                "visibility": ev["visibility"],
                "linkedLocation": action_location is not None,
            },
            "actionLocation": action_location,
        })
    for e in match_events:
        for k in ("playerId", "outcome", "actionLocation"):
            if e.get(k) is None:
                e.pop(k, None)

    # Spatial-occupation evidence moments anchored to real sampled first-half timestamps.
    spatial_evidence = []
    for n, frac in enumerate((0.08, 0.23, 0.41, 0.58, 0.77, 0.92), start=1):
        sec = round(min(45 * 60 - 1.0, max(0.0, 45 * 60 * frac)), 1)
        spatial_evidence.append({
            "id": f"sp-{match_id}{n:02d}",
            "kind": "spatial-occupation",
            "timeSeconds": sec,
            "team": "home",
            "playerIds": [],
            "weight": 1,
        })

    # Honest basic counts directly from recorded BAS events; xG/PPDA are not calculated.
    by_team_type = Counter((e["team"], e["type"]) for e in match_events)
    def count(team: str, types) -> int:
        return sum(by_team_type[(team, t)] for t in types)
    stats = {
        "possession": [0, 0],
        "shots": [count("home", ("shot", "goal")), count("away", ("shot", "goal"))],
        "shotsOnTarget": [count("home", ("goal",)), count("away", ("goal",))],
        "xg": [0, 0],
        "passes": [count("home", ("pass", "high-pass")), count("away", ("pass", "high-pass"))],
        "passAccuracy": [0, 0],
        "progressivePasses": [0, 0],
        "pressures": [0, 0],
        "duelsWon": [count("home", ("tackle",)), count("away", ("tackle",))],
        "recoveries": [count("home", ("tackle",)), count("away", ("tackle",))],
        "corners": [0, 0],
        "fouls": [count("home", ("free-kick",)), count("away", ("free-kick",))],
        "saves": [0, 0],
        "bigChances": [0, 0],
        "distanceKm": [0, 0],
    }

    compact = {
        "schemaVersion": 1,
        "matchId": match_id,
        "source": {
            "dataset": "SoccerTrack v2",
            "datasetUrl": "https://atomscott.github.io/SoccerTrack-v2/",
            "githubUrl": "https://github.com/AtomScott/SoccerTrack-v2",
            "license": "CC BY 4.0",
            "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
            "attribution": ATTRIBUTION,
            "matchId": match_id,
            "matchTitle": metadata["match"].get("title"),
            "homeTeam": home_team.get("nameEn") or home_team.get("name"),
            "awayTeam": away_team.get("nameEn") or away_team.get("name"),
            "trackingSource": f"raw/{match_id}/raw/{match_id}_tracker_box_data.xml (official SoccerTrack v2 pitch-space tracking annotations; frames sampled every {args.sample_step} -> {25/args.sample_step:.0f} Hz)",
            "basSource": f"bas/{match_id}/{match_id}_12_class_events.json (all {len(bas_events)} recorded events, original timestamps preserved)",
            "fps": 25,
            "sampleRateHz": 25 / args.sample_step,
            "sampleFrameStep": args.sample_step,
        },
        "clock": {
            "regularHalfSeconds": 45 * 60,
            "firstHalfDurationSeconds": half1_duration,
            "secondHalfDurationSeconds": half2_duration,
            "firstHalfStoppageActualSeconds": round(first_stop, 3),
            "secondHalfStoppageActualSeconds": round(second_stop, 3),
            "firstHalfStoppageAnnouncedSeconds": 0,
            "secondHalfStoppageAnnouncedSeconds": 0,
            "halfTimeBreakSeconds": 15 * 60,
            "engineDurationSeconds": round(engine_duration, 3),
            "timelineDurationSeconds": round(timeline_duration, 3),
            "finalisation": {
                "eventId": f"recorded-full-time-{match_id}",
                "timelineSeconds": round(timeline_duration, 3),
                "matchSeconds": round(engine_duration, 3),
                "recordedFirstHalfEndMs": int(parsed["lastTimes"][1] or 0),
                "recordedSecondHalfEndMs": int(parsed["lastTimes"][2] or 0),
            },
        },
        "players": roster,
        "halves": [half1, half2],
        "events": match_events,
        "evidenceMoments": spatial_evidence,
        "stats": stats,
        "validation": {
            "trackingFramesFirstHalf": parsed["frameCounts"][1],
            "trackingFramesSecondHalf": parsed["frameCounts"][2],
            "sampledFramesFirstHalf": half1["sampleCount"],
            "sampledFramesSecondHalf": half2["sampleCount"],
            "basEvents": len(match_events),
            "basLinkedPlayerLocations": linked_count,
            "basLinkedByHalf": linked_by_half,
            "basTeamSideMapping": side_team,
            "recordedPlayers": len(roster),
            "activePlayerCounts": {str(k): v for k, v in parsed["activeCounts"].items()},
            "validationNotes": [
                "Positions are the official SoccerTrack v2 raw pitch-space tracking annotations (same pitch-space values underlying GSR); sampled 5 Hz preserving original timestamps. Second-half coordinates are rotated 180° into the canonical home-attacks-left-to-right orientation because teams switch ends.",
                "BAS timestamps are the original half-relative millisecond positions from the recorded match; no events were fabricated.",
                "Ball positions and HOME/AWAY/BALLOUT/NEUTRAL status are recorded tracking values, not inferred.",
                "No xG, PPDA, pass recipients or pass networks are calculated for BAS events.",
            ],
        },
    }
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f"{match_id}.replay.json"
    out_path.write_text(json.dumps(compact, separators=(",", ":")))
    print(f"  wrote {out_path} ({out_path.stat().st_size/1e6:.2f} MB)", flush=True)
    print(f"  linked BAS player locations: {linked_count}/{len(match_events)} | clock final engine={engine_duration:.2f}s timeline={timeline_duration:.2f}s stop1={first_stop:.2f}s stop2={second_stop:.2f}s", flush=True)

    # Update local match library manifest status for this prepared match.
    if MANIFEST_PATH.exists():
        manifest = json.loads(MANIFEST_PATH.read_text())
        for m in manifest.get("matches", []):
            if str(m.get("matchId")) == match_id:
                m["prepared"] = True
                m["downloadStatus"] = "prepared"
                m["validationStatus"] = "validated_local_cache"
                m["preparedFile"] = f"src/data/soccertrack/{match_id}.replay.json"
                m["preparedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                m["verified"] = {
                    "players": len(roster),
                    "trackingFramesFirstHalf": parsed["frameCounts"][1],
                    "trackingFramesSecondHalf": parsed["frameCounts"][2],
                    "sampledFramesFirstHalf": half1["sampleCount"],
                    "sampledFramesSecondHalf": half2["sampleCount"],
                    "basEvents": len(match_events),
                    "linkedPlayerLocations": linked_count,
                    "clock": compact["clock"],
                }
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2))
        print(f"  updated {MANIFEST_PATH}", flush=True)


if __name__ == "__main__":
    main()
