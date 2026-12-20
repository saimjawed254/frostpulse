#!/usr/bin/env python3
"""Seed realistic Patna community responders, high-risk seniors, and baseline incidents into live FrostPulse DynamoDB.

Usage:
  python scripts/seed_live_dynamodb.py [--region us-east-1] [--reset]

Creates new seed keys and refreshes rows marked with `isSeedDemo=True`.
A conditional write leaves any unmarked row at a seed key untouched.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import boto3
from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError

PATNA_ZONES = [
    ("zone_kankarbagh", "Kankarbagh", 25.59333, 85.16667),
    ("zone_bankipur", "Bankipur", 25.6130, 85.1440),
    ("zone_patna_city", "Patna City", 25.5950, 85.2210),
    ("zone_kumhrar", "Kumhrar", 25.5916, 85.1863),
    ("zone_rajendra_nagar", "Rajendra Nagar", 25.6032, 85.1627),
    ("zone_transport_nagar", "Transport Nagar", 25.57914, 85.18844),
    ("zone_gandhi_maidan", "Gandhi Maidan", 25.6125, 85.1411),
    ("zone_digha", "Digha", 25.6459, 85.0952),
    ("zone_patliputra", "Patliputra Colony", 25.6260, 85.1125),
    ("zone_khajpura", "Khajpura", 25.6085, 85.0840),
]

VOL_NAMES = [
    "Aarav Sharma", "Kavya Joshi", "Rohit Mehta", "Sana Khan", "Vikram Bedi",
    "Neha Verma", "Arjun Malhotra", "Simran Kaur", "Deepak Yadav", "Pooja Nair",
    "Karan Kapoor", "Ritu Chauhan", "Manish Tiwari", "Ananya Das", "Tarun Rawat",
    "Sneha Gupta", "Harshvardhan Gill", "Meenakshi Iyer", "Nitin Bansal", "Divya Menon",
    "Raghav Saxena", "Ayesha Siddiqui", "Gaurav Jain", "Pallavi Kulkarni", "Saurabh Mishra",
    "Kriti Bhatia", "Vivek Pandey", "Shruti Kulkarni", "Pankaj Arora", "Tanya Sethi",
]

MEMBER_NAMES = [
    "Ramesh Verma", "Savitri Devi", "Harish Malhotra", "Kamla Bisht", "Mohan Lal",
    "Shanti Devi", "Om Prakash", "Pushpa Sharma", "Brijeshwar Rao", "Geeta Kapoor",
    "Suresh Aggarwal", "Lata Kumari", "Rajendra Prasad", "Kanta Rani", "Baldev Singh",
    "Usha Devi", "Prem Chand", "Vimla Joshi", "Dharampal Gupta", "Shakuntala Nair",
]

RISK_CONDITIONS = [
    ["HYPERTENSION", "LIVING_ALONE"],
    ["HEART", "BP_MEDS"],
    ["ASTHMA", "COPD"],
    ["DIABETES", "MOBILITY"],
]


def dec(val: float) -> Decimal:
    return Decimal(str(round(val, 5)))


def build_seed_users(now_iso: str) -> list[dict]:
    users: list[dict] = []

    named_vols = [
        {
            "userId": "usr_aarav",
            "email": "usr_aarav@seed.frostpulse.in",
            "name": "Aarav Sharma",
            "role": "member",
            "zoneId": "zone_kankarbagh",
            "lat": dec(25.59443),
            "lon": dec(85.16887),
            "age": 29,
            "volunteerMode": True,
            "available": True,
            "onboardingComplete": True,
            "isJudgeDemo": False,
            "isSeedDemo": True,
            "lang": "en",
            "conditions": [],
            "skills": ["First Aid", "Two-Wheeler"],
            "activeIncidentId": None,
            "latestCheckinStatus": "OK",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "userId": "usr_kavya",
            "email": "usr_kavya@seed.frostpulse.in",
            "name": "Kavya Joshi (Unit R-14)",
            "role": "member",
            "zoneId": "zone_kankarbagh",
            "lat": dec(25.59133),
            "lon": dec(85.16397),
            "age": 32,
            "volunteerMode": True,
            "available": False,
            "onboardingComplete": True,
            "isJudgeDemo": False,
            "isSeedDemo": True,
            "lang": "en",
            "conditions": [],
            "skills": ["Blanket Van", "Thermal Kit"],
            "vehicle": "Eeco Relief Van BR-1C-4412",
            "activeIncidentId": "inc_seed_502",
            "latestCheckinStatus": "OK",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "userId": "usr_rohit",
            "email": "usr_rohit@seed.frostpulse.in",
            "name": "Rohit Mehta (Unit R-02)",
            "role": "member",
            "zoneId": "zone_bankipur",
            "lat": dec(25.6135),
            "lon": dec(85.1433),
            "age": 35,
            "volunteerMode": True,
            "available": True,
            "onboardingComplete": True,
            "isJudgeDemo": False,
            "isSeedDemo": True,
            "lang": "en",
            "conditions": [],
            "skills": ["CPR Certified", "Ambulance Van Support"],
            "vehicle": "Rapid Rescue Van BR-2A-8810",
            "activeIncidentId": None,
            "latestCheckinStatus": "OK",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
        {
            "userId": "usr_sana",
            "email": "usr_sana@seed.frostpulse.in",
            "name": "Sana Khan",
            "role": "member",
            "zoneId": "zone_patna_city",
            "lat": dec(25.5937),
            "lon": dec(85.2227),
            "age": 27,
            "volunteerMode": True,
            "available": True,
            "onboardingComplete": True,
            "isJudgeDemo": False,
            "isSeedDemo": True,
            "lang": "en",
            "conditions": [],
            "skills": ["Blanket Runner", "Paramedic"],
            "activeIncidentId": None,
            "latestCheckinStatus": "OK",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
    ]
    users.extend(named_vols)

    vol_offsets = [(0.008, -0.009), (-0.009, 0.011), (0.014, 0.006)]
    for zi, (zone_id, _name, zlat, zlon) in enumerate(PATNA_ZONES):
        for vi in range(3):
            idx = zi * 3 + vi
            is_driver = vi == 0
            dlat, dlon = vol_offsets[vi]
            uid = f"usr_vol_auto_{idx}"
            item = {
                "userId": uid,
                "email": f"{uid}@seed.frostpulse.in",
                "name": f"{VOL_NAMES[idx % len(VOL_NAMES)]}" + (f" (Van R-{zi + 10})" if is_driver else ""),
                "role": "member",
                "zoneId": zone_id,
                "lat": dec(zlat + dlat),
                "lon": dec(zlon + dlon),
                "age": 26 + (idx % 16),
                "volunteerMode": True,
                "available": idx % 5 != 0,
                "onboardingComplete": True,
                "isJudgeDemo": False,
                "isSeedDemo": True,
                "lang": "en",
                "conditions": [],
                "skills": ["Blanket Van", "Oxygen Kit"] if is_driver else ["First Aid", "Community Responder"],
                "activeIncidentId": None,
                "latestCheckinStatus": "OK",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
            if is_driver:
                item["vehicle"] = f"Relief Van BR-{zi + 1}C-{1020 + idx}"
            users.append(item)

    mem_offsets = [(-0.004, -0.005), (0.011, 0.008), (-0.012, 0.013), (0.006, -0.015)]
    for zi, (zone_id, _name, zlat, zlon) in enumerate(PATNA_ZONES):
        for mi in range(4):
            idx = zi * 4 + mi
            dlat, dlon = mem_offsets[mi]
            uid = "usr_ramesh" if idx == 0 else ("usr_savitri" if idx == 4 else f"usr_mem_{idx}")
            status = "PENDING" if idx % 4 == 0 else ("NEED_RUNNER" if idx % 7 == 0 else "OK")
            users.append({
                "userId": uid,
                "email": f"{uid}@seed.frostpulse.in",
                "name": MEMBER_NAMES[idx % len(MEMBER_NAMES)],
                "role": "member",
                "zoneId": zone_id,
                "lat": dec(zlat + dlat),
                "lon": dec(zlon + dlon),
                "age": 66 + ((idx * 3) % 18),
                "volunteerMode": False,
                "available": False,
                "onboardingComplete": True,
                "isJudgeDemo": False,
                "isSeedDemo": True,
                "lang": "en",
                "conditions": RISK_CONDITIONS[idx % len(RISK_CONDITIONS)],
                "skills": [],
                "latestCheckinStatus": status,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            })

    return users


def build_baseline_incidents(now_dt: datetime) -> list[dict]:
    now_iso = now_dt.isoformat()
    earlier_iso = (now_dt - timedelta(minutes=42)).isoformat()
    # Keep live DB clean at baseline: 1 active relief van dispatch (shows route line),
    # 1 escalated HQ-backup watch case (actionable in HQ & Ward queues), and 1 completed handover.
    return [
        {
            "incidentId": "inc_seed_502",
            "type": "UNHOUSED",
            "status": "DISPATCHED",
            "reporterId": "usr_aarav",
            "reporterName": "Unhoused (2 persons)",
            "zoneId": "zone_kankarbagh",
            "zoneName": "Kankarbagh",
            "lat": dec(25.59153),
            "lon": dec(85.16497),
            "notes": "Two elderly men near Kankarbagh bus stand without blankets",
            "triage": {
                "severityScore": 7,
                "confidence": Decimal("0.91"),
                "dispatchType": "BLANKET_SHELTER_TRANSFER",
                "rationale": "Exposed to cold wind chill with dense fog; immediate blanket and shelter transfer needed.",
                "checklist": [
                    "Deliver 2 thermal blankets immediately",
                    "Check responsiveness and offer warm hydration",
                    "Escort to Demo Night Shelter #01 (Kankarbagh)",
                ],
                "hindiVoiceScript": "कंकड़बाग बस स्टैंड के पास दो बेघर बुजुर्गों को कंबल और आश्रय की आवश्यकता है।",
                "englishVoiceScript": "Two elderly unhoused individuals near Kankarbagh bus stop require blankets and shelter transfer.",
            },
            "audioUrl": None,
            "photoUrl": None,
            "stepFunction": None,
            "assignedVolunteer": {
                "userId": "usr_kavya",
                "name": "Kavya Joshi (Unit R-14)",
                "distanceM": 180,
                "etaMin": 2,
            },
            "targetShelterId": "shl_01",
            "targetShelterName": "Demo Night Shelter #01 (Kankarbagh)",
            "reliefItems": ["2 Thermal Blankets", "2 Shelter Beds"],
            "campStatus": "PREPARING",
            "hqBackupRequested": False,
            "isSeedDemo": True,
            "timeline": [
                {"at": now_iso, "event": "UNHOUSED_PINNED", "detail": "2 people flagged near bus stand"},
                {"at": now_iso, "event": "DISPATCHED", "detail": "Kavya Joshi (Unit R-14) + Demo Night Shelter #01 assigned"},
                {"at": now_iso, "event": "CAMP_PREPARING", "detail": "Night Shelter #01 confirmed preparing blankets"},
            ],
            "createdAt": now_iso,
        },
        {
            "incidentId": "inc_seed_503",
            "type": "MED_CHECK",
            "status": "ESCALATED_2KM",
            "reporterId": "usr_savitri",
            "reporterName": "Savitri Devi (79)",
            "zoneId": "zone_bankipur",
            "zoneName": "Bankipur",
            "lat": dec(25.6136),
            "lon": dec(85.1447),
            "notes": "Unanswered cold-snap check-in + out of BP medication",
            "triage": {
                "severityScore": 8,
                "confidence": Decimal("0.89"),
                "dispatchType": "PHARMACY_RUNNER",
                "rationale": "Missed automated check-in in sharp chill zone; needs welfare check and BP refill.",
                "checklist": [
                    "Verify senior consciousness at door",
                    "Deliver prescribed Amlodipine refill",
                    "Check indoor room heating safety",
                ],
                "hindiVoiceScript": "बांकीपुर में 79 वर्षीय सावित्री देवी ने चेक-इन का उत्तर नहीं दिया।",
                "englishVoiceScript": "79-year-old Savitri Devi in Bankipur missed her cold-snap check-in.",
            },
            "audioUrl": None,
            "photoUrl": None,
            "stepFunction": None,
            "assignedVolunteer": None,
            "targetShelterId": "shl_03",
            "targetShelterName": "Bankipur Demo Night Shelter #02",
            "reliefItems": ["BP Med Kit"],
            "campStatus": "NOTIFIED",
            "hqBackupRequested": True,
            "isSeedDemo": True,
            "timeline": [
                {"at": now_iso, "event": "CHECKIN_UNANSWERED", "detail": "Automated cold-snap check-in unanswered"},
                {"at": now_iso, "event": "ESCALATED_2KM", "detail": "Escalated to 2km radius + HQ backup requested"},
            ],
            "createdAt": now_iso,
        },
        {
            "incidentId": "inc_seed_504",
            "type": "UNHOUSED",
            "status": "RESOLVED",
            "reporterId": "usr_sana",
            "reporterName": "Unhoused (4 persons)",
            "zoneId": "zone_patna_city",
            "zoneName": "Patna City",
            "lat": dec(25.5974),
            "lon": dec(85.2158),
            "notes": "Family stranded near Old Patna City depot in dense fog",
            "triage": {
                "severityScore": 8,
                "confidence": Decimal("0.90"),
                "dispatchType": "BLANKET_SHELTER_TRANSFER",
                "rationale": "Transferred to Patna City Winter Camp during morning fog shift.",
                "checklist": ["Provide 4 thermal blankets", "Transfer to Patna City Winter Camp"],
                "hindiVoiceScript": "पटना सिटी डिपो के पास परिवार को कंबल और आश्रय दिया गया।",
                "englishVoiceScript": "Four individuals near Patna City depot transferred safely to shelter.",
            },
            "audioUrl": None,
            "photoUrl": None,
            "stepFunction": None,
            "assignedVolunteer": {
                "userId": "usr_vol_auto_6",
                "name": "Arjun Malhotra (Van R-12)",
                "distanceM": 320,
                "etaMin": 3,
            },
            "targetShelterId": "shl_auto_2_1",
            "targetShelterName": "Patna City Winter Relief Tent #32",
            "reliefItems": ["4 Thermal Blankets", "Hot Meals"],
            "campStatus": "ARRIVED",
            "hqBackupRequested": False,
            "isSeedDemo": True,
            "timeline": [
                {"at": earlier_iso, "event": "UNHOUSED_PINNED", "detail": "4 individuals reported near depot"},
                {"at": earlier_iso, "event": "DISPATCHED", "detail": "Arjun Malhotra (Van R-12) assigned"},
                {"at": earlier_iso, "event": "RESOLVED", "detail": "Handover complete at Patna City Winter Relief Tent #32"},
            ],
            "createdAt": earlier_iso,
        },
    ]


def clear_seed_data(table, key: str) -> int:
    deleted = 0
    seeded = Attr("isSeedDemo").eq(True)
    scan_kwargs = {"FilterExpression": seeded}
    while True:
        response = table.scan(**scan_kwargs)
        for item in response.get("Items", []):
            try:
                table.delete_item(Key={key: item[key]}, ConditionExpression=seeded)
            except ClientError as error:
                if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                    raise
            else:
                deleted += 1
        if "LastEvaluatedKey" not in response:
            return deleted
        scan_kwargs["ExclusiveStartKey"] = response["LastEvaluatedKey"]


def write_seed_data(table, key: str, items: list[dict]) -> int:
    written = 0
    may_write = Attr(key).not_exists() | Attr("isSeedDemo").eq(True)
    for item in items:
        try:
            table.put_item(Item=item, ConditionExpression=may_write)
        except ClientError as error:
            if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
        else:
            written += 1
    return written


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed live FrostPulse DynamoDB tables.")
    parser.add_argument("--region", default="us-east-1", help="AWS region (default: us-east-1)")
    parser.add_argument("--users-table", default="FrostPulse_Users")
    parser.add_argument("--incidents-table", default="FrostPulse_Incidents")
    parser.add_argument("--reset", action="store_true", help="Delete previously seeded demo records before reseeding")
    args = parser.parse_args()

    ddb = boto3.resource("dynamodb", region_name=args.region)
    users_table = ddb.Table(args.users_table)
    incidents_table = ddb.Table(args.incidents_table)

    if args.reset:
        du = clear_seed_data(users_table, "userId")
        di = clear_seed_data(incidents_table, "incidentId")
        print(f"Cleared prior seed items: users={du}, incidents={di}")

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    users = build_seed_users(now_iso)
    incidents = build_baseline_incidents(now_dt)

    written_users = write_seed_data(users_table, "userId", users)
    written_incidents = write_seed_data(incidents_table, "incidentId", incidents)
    print(f"Seeded {args.users_table}: {written_users} users; skipped {len(users) - written_users} existing non-seed keys")
    print(f"Seeded {args.incidents_table}: {written_incidents} incidents; skipped {len(incidents) - written_incidents} existing non-seed keys")


if __name__ == "__main__":
    main()
