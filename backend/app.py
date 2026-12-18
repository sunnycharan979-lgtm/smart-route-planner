
from flask import Flask, jsonify, request
from flask_cors import CORS
import requests
import time

# ==========================================
# SMART ROUTE PLANNER - VALHALLA BACKEND
# ==========================================

app = Flask(__name__)
CORS(app)

location_cache = {}
last_search_time = 0

HEADERS = {
    "User-Agent": "SmartRoutePlanner/1.0 (student project)"
}

VALHALLA_URL = "https://valhalla1.openstreetmap.de/route"


# ==========================================
# 1. TRAVEL MODE CONFIGURATION
# ==========================================

ROUTING_MODES = {
    "car": "auto",
    "driving": "auto",       # Backward compatibility
    "motorcycle": "motorcycle",
    "cycling": "bicycle",
    "walking": "pedestrian"
}


# ==========================================
# 2. NOMINATIM REQUEST HELPER
# ==========================================

def nominatim_search(place):

    global last_search_time

    elapsed = time.monotonic() - last_search_time

    if elapsed < 1.1:
        time.sleep(1.1 - elapsed)

    url = "https://nominatim.openstreetmap.org/search"

    params = {
        "q": f"{place}, Telangana, India",
        "format": "jsonv2",
        "limit": 5,
        "countrycodes": "in",
        "viewbox": "78.20,17.60,78.70,17.20",
        "bounded": 0,
        "addressdetails": 1
    }

    last_search_time = time.monotonic()

    response = requests.get(
        url,
        params=params,
        headers=HEADERS,
        timeout=20
    )

    response.raise_for_status()

    return response.json()


# ==========================================
# 3. GET LOCATION COORDINATES
# ==========================================

def get_coordinates(place):

    cache_key = place.lower().strip()

    if cache_key in location_cache:
        return location_cache[cache_key]

    results = nominatim_search(place)

    if not results:
        return None

    best_result = results[0]

    location = {
        "name": best_result["display_name"],
        "latitude": float(best_result["lat"]),
        "longitude": float(best_result["lon"])
    }

    location_cache[cache_key] = location

    return location


# ==========================================
# 4. LOCATION SUGGESTIONS
# ==========================================

def search_location_candidates(place):

    results = nominatim_search(place)

    locations = []

    for item in results:

        locations.append({
            "name": item["display_name"],
            "latitude": float(item["lat"]),
            "longitude": float(item["lon"])
        })

    return locations


# ==========================================
# 5. VALHALLA ROUTING FUNCTION
# ==========================================

def get_road_route(
    start_location,
    destination_location,
    mode="car"
):

    if mode not in ROUTING_MODES:
        raise ValueError("Invalid travel mode")

    costing = ROUTING_MODES[mode]

    payload = {

        "locations": [
            {
                "lat": start_location["latitude"],
                "lon": start_location["longitude"]
            },
            {
                "lat": destination_location["latitude"],
                "lon": destination_location["longitude"]
            }
        ],

        "costing": costing,

        "units": "kilometers",

        "format": "osrm",

        "shape_format": "geojson",

        "alternates": 2

    }

    print("\n========== ROUTING DEBUG ==========")
    print("SELECTED MODE:", mode)
    print("VALHALLA COSTING:", costing)
    print("START:", start_location)
    print("DESTINATION:", destination_location)
    print("===================================\n")

    try:

        response = requests.post(
            VALHALLA_URL,
            json=payload,
            headers=HEADERS,
            timeout=45
        )

    except requests.RequestException as error:

        raise RuntimeError(
            f"Unable to contact Valhalla: {error}"
        )

    if not response.ok:

        try:
            error_data = response.json()

            detail = (
                error_data.get("error")
                or error_data.get("message")
                or response.text
            )

        except ValueError:
            detail = response.text

        raise RuntimeError(
            f"Valhalla HTTP {response.status_code}: {detail}"
        )

    try:
        data = response.json()

    except ValueError:
        raise RuntimeError(
            "Valhalla returned invalid JSON."
        )

    if data.get("code") != "Ok":

        raise RuntimeError(
            data.get("message", "No route was found.")
        )

    routes = data.get("routes", [])

    if not routes:
        raise RuntimeError(
            "Valhalla did not return any routes."
        )

    return routes


# ==========================================
# 6. HOME API
# ==========================================

@app.route("/")
def home():

    return jsonify({
        "message": "Welcome to Smart Route Planner!",
        "status": "Backend is running successfully",
        "routing_engine": "Valhalla",
        "travel_modes": ROUTING_MODES
    })


# ==========================================
# 7. BASIC ROUTE API
# ==========================================

@app.route("/api/route", methods=["POST"])
def search_route():

    data = request.get_json(silent=True) or {}

    start = str(data.get("start", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not start or not destination:
        return jsonify({
            "error": "Both locations are required"
        }), 400

    return jsonify({
        "message": "Locations received successfully!",
        "start": start,
        "destination": destination,
        "status": "Ready for route calculation"
    })


# ==========================================
# 8. LOCATION SUGGESTIONS API
# ==========================================

@app.route("/api/search-locations", methods=["POST"])
def search_locations():

    data = request.get_json(silent=True) or {}

    place = str(data.get("place", "")).strip()

    if not place:
        return jsonify({
            "error": "Please enter a location"
        }), 400

    try:

        locations = search_location_candidates(place)

        if not locations:
            return jsonify({
                "error": "No matching locations found"
            }), 404

        return jsonify({
            "message": "Locations found successfully!",
            "locations": locations
        })

    except requests.Timeout:

        return jsonify({
            "error": "Location search timed out. Try again."
        }), 504

    except requests.RequestException as error:

        app.logger.exception("Location search failed")

        return jsonify({
            "error": f"Location service error: {str(error)}"
        }), 502


# ==========================================
# 9. GEOCODING API
# ==========================================

@app.route("/api/geocode", methods=["POST"])
def geocode_location():

    data = request.get_json(silent=True) or {}

    place = str(data.get("place", "")).strip()

    if not place:
        return jsonify({
            "error": "Please enter a location"
        }), 400

    try:

        location = get_coordinates(place)

        if location is None:
            return jsonify({
                "error": "Location not found"
            }), 404

        return jsonify({
            "message": "Location found successfully!",
            "location": location
        })

    except requests.Timeout:

        return jsonify({
            "error": "Geocoding timed out. Please try again."
        }), 504

    except requests.RequestException as error:

        app.logger.exception("Geocoding failed")

        return jsonify({
            "error": f"Location service error: {str(error)}"
        }), 502


# ==========================================
# 10. DIRECTIONS API
# ==========================================

@app.route("/api/directions", methods=["POST"])
def get_directions():

    data = request.get_json(silent=True) or {}

    start = str(data.get("start", "")).strip()

    destination = str(
        data.get("destination", "")
    ).strip()

    mode = str(
        data.get("mode", "car")
    ).strip().lower()

    if not start or not destination:
        return jsonify({
            "error": "Both starting point and destination are required"
        }), 400

    if mode not in ROUTING_MODES:
        return jsonify({
            "error": "Invalid travel mode"
        }), 400

    if start.lower() == destination.lower():
        return jsonify({
            "error": "Starting point and destination cannot be the same"
        }), 400

    try:

        # Find starting location
        start_location = get_coordinates(start)

        if start_location is None:
            return jsonify({
                "error": "Starting location not found."
            }), 404

        # Find destination
        destination_location = get_coordinates(destination)

        if destination_location is None:
            return jsonify({
                "error": "Destination not found."
            }), 404

        print("\n========== LOCATION DEBUG ==========")
        print("START INPUT:", start)
        print("START LOCATION:", start_location)
        print("DESTINATION INPUT:", destination)
        print("DESTINATION LOCATION:", destination_location)
        print("TRAVEL MODE:", mode)
        print("====================================\n")

        # Calculate routes
        routes = get_road_route(
            start_location,
            destination_location,
            mode
        )

        route_options = []

        for index, route in enumerate(routes):

            distance_km = route["distance"] / 1000
            duration_minutes = route["duration"] / 60

            route_options.append({
                "route_number": index + 1,
                "distance_km": round(distance_km, 2),
                "duration_minutes": round(duration_minutes, 2),
                "geometry": route["geometry"]
            })

        return jsonify({
            "message": "Routes calculated successfully!",
            "mode": mode,
            "costing": ROUTING_MODES[mode],
            "routing_engine": "Valhalla",
            "start": start_location,
            "destination": destination_location,
            "routes": route_options,
            "time_note": (
                "Travel times are routing estimates, "
                "not live traffic predictions."
            )
        })

    except requests.Timeout:

        app.logger.exception("Routing request timed out")

        return jsonify({
            "error": "Routing request timed out. Please try again."
        }), 504

    except requests.RequestException as error:

        app.logger.exception("Routing request failed")

        return jsonify({
            "error": f"Routing service error: {str(error)}"
        }), 502

    except RuntimeError as error:

        app.logger.exception("Route calculation failed")

        return jsonify({
            "error": f"Route calculation failed: {str(error)}"
        }), 502

    except ValueError as error:

        return jsonify({
            "error": str(error)
        }), 400

    except (KeyError, TypeError):

        app.logger.exception("Unexpected routing response")

        return jsonify({
            "error": "The routing service returned an unexpected response."
        }), 502

# ==========================================
# TRANSIT ENGINE (merged from transit.py)
# ==========================================


import csv
import os
import sqlite3
import math

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo


# ==========================================
# SMART ROUTE PLANNER - TRANSIT DATA ENGINE
# ==========================================

BASE_DIR = os.path.join(
    os.path.dirname(__file__),
    "transit_data"
)

DB_PATH = os.path.join(
    os.path.dirname(__file__),
    "transit.db"
)

TIMEZONE = ZoneInfo("Asia/Kolkata")


# ==========================================
# READ GTFS FILES
# ==========================================

def read_gtfs(folder, filename):

    path = os.path.join(BASE_DIR, folder, filename)

    if not os.path.isfile(path):
        return []

    with open(
        path,
        "r",
        encoding="utf-8-sig",
        newline=""
    ) as file:

        return list(csv.DictReader(file))


# ==========================================
# CURRENT TIME
# ==========================================

def get_current_time():

    return datetime.now(TIMEZONE)


# ==========================================
# SERVICE CALENDAR
# ==========================================

def service_is_active(service, current_time):

    today = current_time.strftime("%Y%m%d")
    weekday = current_time.strftime("%A").lower()

    start_date = service.get("start_date", "")
    end_date = service.get("end_date", "")

    if not start_date or not end_date:
        return False

    if not (start_date <= today <= end_date):
        return False

    return service.get(weekday) == "1"


# ==========================================
# TRANSIT ENGINE
# ==========================================

class TransitEngine:

    def __init__(self):

        self.metro = {}
        self.bus = {}

        self.load_all()

    def load_transport(self, transport):

        print(f"\nLoading {transport.upper()} data...")

        routes = read_gtfs(transport, "routes.txt")
        stops = read_gtfs(transport, "stops.txt")
        trips = read_gtfs(transport, "trips.txt")
        calendar = read_gtfs(transport, "calendar.txt")

        calendar_dates = read_gtfs(
            transport,
            "calendar_dates.txt"
        )

        feed_info = read_gtfs(
            transport,
            "feed_info.txt"
        )

        stop_lookup = {
            stop["stop_id"]: stop
            for stop in stops
        }

        route_lookup = {
            route["route_id"]: route
            for route in routes
        }

        trip_lookup = {
            trip["trip_id"]: trip
            for trip in trips
        }

        service_lookup = {
            service["service_id"]: service
            for service in calendar
        }

        result = {
            "routes": route_lookup,
            "stops": stop_lookup,
            "trips": trip_lookup,
            "calendar": service_lookup,
            "calendar_dates": calendar_dates,
            "feed_info": feed_info[0] if feed_info else {}
        }

        print("Routes:", len(route_lookup))
        print("Stops:", len(stop_lookup))
        print("Trips:", len(trip_lookup))
        print("Services:", len(service_lookup))
        print("Calendar exceptions:", len(calendar_dates))

        if feed_info:

            print(
                "Feed version:",
                feed_info[0].get("feed_version", "Not provided")
            )

            print(
                "Feed start date:",
                feed_info[0].get("feed_start_date", "Not provided")
            )

            print(
                "Feed end date:",
                feed_info[0].get("feed_end_date", "Not provided")
            )

        return result

    def load_all(self):

        self.metro = self.load_transport("metro")
        self.bus = self.load_transport("bus")

        print("\nTransit datasets loaded successfully!")


# ==========================================
# ACTIVE SERVICES
# ==========================================

def get_active_services(
    engine,
    transport,
    current_time=None
):

    if current_time is None:
        current_time = get_current_time()

    if transport not in ("metro", "bus"):
        raise ValueError(
            "Transport must be 'metro' or 'bus'."
        )

    dataset = (
        engine.metro
        if transport == "metro"
        else engine.bus
    )

    today = current_time.strftime("%Y%m%d")

    active = set()

    for service in dataset["calendar"].values():

        if service_is_active(service, current_time):
            active.add(service["service_id"])

    for exception in dataset["calendar_dates"]:

        if exception.get("date") != today:
            continue

        service_id = exception.get("service_id")
        exception_type = exception.get("exception_type")

        if exception_type == "1":
            active.add(service_id)

        elif exception_type == "2":
            active.discard(service_id)

    return {
        "transport": transport,
        "date": current_time.strftime("%d-%m-%Y"),
        "time": current_time.strftime("%I:%M %p"),
        "active_services": sorted(active),
        "active_service_count": len(active)
    }


# ==========================================
# DATASET INFORMATION
# ==========================================

def get_dataset_info(engine, transport):

    if transport not in ("metro", "bus"):
        raise ValueError(
            "Transport must be 'metro' or 'bus'."
        )

    dataset = (
        engine.metro
        if transport == "metro"
        else engine.bus
    )

    return {
        "transport": transport,
        "feed_info": dataset["feed_info"],
        "route_count": len(dataset["routes"]),
        "stop_count": len(dataset["stops"]),
        "trip_count": len(dataset["trips"])
    }


# ==========================================
# FIND STOPS
# ==========================================

def find_stop(engine, transport, search_text):

    if transport not in ("metro", "bus"):
        raise ValueError(
            "Transport must be 'metro' or 'bus'."
        )

    dataset = (
        engine.metro
        if transport == "metro"
        else engine.bus
    )

    search_text = search_text.lower().strip()

    results = []

    for stop in dataset["stops"].values():

        name = stop.get("stop_name", "")

        if search_text in name.lower():

            results.append({
                "stop_id": stop["stop_id"],
                "stop_name": name,
                "latitude": stop.get("stop_lat"),
                "longitude": stop.get("stop_lon")
            })

    return results


# ==========================================
# UPCOMING DEPARTURES FROM ONE STOP
# ==========================================

def get_upcoming_departures(
    engine,
    transport,
    stop_id,
    limit=10
):

    if transport not in ("metro", "bus"):
        raise ValueError(
            "Transport must be 'metro' or 'bus'."
        )

    current_time = get_current_time()

    active_services = set(
        get_active_services(
            engine,
            transport,
            current_time
        )["active_services"]
    )

    if not active_services:
        return []

    current_seconds = (
        current_time.hour * 3600
        + current_time.minute * 60
        + current_time.second
    )

    dataset = (
        engine.metro
        if transport == "metro"
        else engine.bus
    )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:

        cursor = connection.cursor()

        cursor.execute("""
            SELECT
                trip_id,
                stop_sequence,
                arrival_seconds,
                departure_seconds
            FROM stop_times
            WHERE transport = ?
              AND stop_id = ?
              AND departure_seconds >= ?
            ORDER BY departure_seconds
            LIMIT 500
        """, (
            transport,
            stop_id,
            current_seconds
        ))

        rows = cursor.fetchall()

    finally:
        connection.close()

    departures = []

    for row in rows:

        trip = dataset["trips"].get(
            row["trip_id"]
        )

        if not trip:
            continue

        if trip.get("service_id") not in active_services:
            continue

        route = dataset["routes"].get(
            trip.get("route_id"),
            {}
        )

        seconds = row["departure_seconds"]

        departure_time = (
            f"{seconds // 3600:02d}:"
            f"{(seconds % 3600) // 60:02d}:"
            f"{seconds % 60:02d}"
        )

        departures.append({

            "transport": transport,

            "trip_id": row["trip_id"],

            "route_id": trip.get("route_id"),

            "route_name": route.get("route_long_name"),

            "trip_name": trip.get("trip_short_name"),

            "stop_id": stop_id,

            "stop_sequence": row["stop_sequence"],

            "departure_time": departure_time

        })

        if len(departures) >= limit:
            break

    return departures


# ==========================================
# DEPARTURES FROM ALL STATION PLATFORMS
# ==========================================

def get_station_departures(
    engine,
    transport,
    station_name,
    limit=10
):

    stops = find_stop(
        engine,
        transport,
        station_name
    )

    if not stops:
        return []

    all_departures = []

    for stop in stops:

        departures = get_upcoming_departures(
            engine,
            transport,
            stop["stop_id"],
            limit=limit
        )

        for departure in departures:

            departure["stop_name"] = stop["stop_name"]
            departure["platform_id"] = stop["stop_id"]

        all_departures.extend(departures)

    unique_departures = {}

    for departure in all_departures:

        key = (
            departure["trip_id"],
            departure["platform_id"]
        )

        unique_departures[key] = departure

    sorted_departures = sorted(
        unique_departures.values(),
        key=lambda item: item["departure_time"]
    )

    return sorted_departures[:limit]



# ==========================================
# TRANSIT DATABASE BUILDER (from schedule_db.py)
# ==========================================

def time_to_seconds(value):
    """Convert GTFS HH:MM:SS into seconds."""
    try:
        hours, minutes, seconds = map(int, value.split(":"))
        return hours * 3600 + minutes * 60 + seconds
    except (ValueError, AttributeError):
        return None


def build_transit_database(force=False):
    """
    Build transit.db from GTFS stop_times files.
    Existing populated databases are preserved unless force=True.
    """
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    cursor = connection.cursor()

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS stop_times (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transport TEXT NOT NULL,
            trip_id TEXT NOT NULL,
            stop_sequence INTEGER NOT NULL,
            stop_id TEXT NOT NULL,
            arrival_seconds INTEGER,
            departure_seconds INTEGER
        )
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_stop_departure
        ON stop_times (transport, stop_id, departure_seconds)
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_trip_sequence
        ON stop_times (transport, trip_id, stop_sequence)
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_stop_trip
        ON stop_times (transport, stop_id, trip_id)
    """)
    connection.commit()

    cursor.execute("SELECT COUNT(*) FROM stop_times")
    existing_count = cursor.fetchone()[0]
    if existing_count and not force:
        connection.close()
        print(f"Using existing transit database ({existing_count:,} records).")
        return existing_count

    for transport in ("metro", "bus"):
        file_path = os.path.join(BASE_DIR, transport, "stop_times.txt")
        if not os.path.isfile(file_path):
            print(f"GTFS file not found: {file_path}")
            continue

        if force:
            cursor.execute("DELETE FROM stop_times WHERE transport = ?", (transport,))
        else:
            cursor.execute("SELECT COUNT(*) FROM stop_times WHERE transport = ?", (transport,))
            if cursor.fetchone()[0]:
                continue

        batch = []
        total = 0
        with open(file_path, "r", encoding="utf-8-sig", newline="") as file:
            reader = csv.DictReader(file)
            for row in reader:
                arrival = time_to_seconds(row.get("arrival_time"))
                departure = time_to_seconds(row.get("departure_time"))
                try:
                    sequence = int(row["stop_sequence"])
                except (ValueError, KeyError, TypeError):
                    continue
                if arrival is None or departure is None:
                    continue

                batch.append((
                    transport, row["trip_id"], sequence, row["stop_id"],
                    arrival, departure
                ))
                if len(batch) >= 10000:
                    cursor.executemany("""
                        INSERT INTO stop_times
                        (transport, trip_id, stop_sequence, stop_id,
                         arrival_seconds, departure_seconds)
                        VALUES (?, ?, ?, ?, ?, ?)
                    """, batch)
                    total += len(batch)
                    batch.clear()

        if batch:
            cursor.executemany("""
                INSERT INTO stop_times
                (transport, trip_id, stop_sequence, stop_id,
                 arrival_seconds, departure_seconds)
                VALUES (?, ?, ?, ?, ?, ?)
            """, batch)
            total += len(batch)

        connection.commit()
        print(f"Imported {total:,} {transport} timetable records.")

    cursor.execute("SELECT COUNT(*) FROM stop_times")
    final_count = cursor.fetchone()[0]
    connection.close()
    print(f"Transit database ready: {final_count:,} records.")
    return final_count


# ==========================================
# NEARBY TRANSIT STOP FINDER
# ==========================================

def calculate_distance_km(lat1, lon1, lat2, lon2):
    """Calculate straight-line distance between two coordinates."""
    earth_radius = 6371.0

    lat1 = math.radians(float(lat1))
    lon1 = math.radians(float(lon1))
    lat2 = math.radians(float(lat2))
    lon2 = math.radians(float(lon2))

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2)
        * math.sin(dlon / 2) ** 2
    )
    return 2 * earth_radius * math.asin(math.sqrt(a))


def find_nearby_transit_stops(
    engine, latitude, longitude, transport, radius_km=3, limit=10
):
    """Return nearby boardable bus stops or metro platforms, nearest first."""
    if transport not in ("metro", "bus"):
        raise ValueError("Transport must be 'metro' or 'bus'.")

    dataset = engine.metro if transport == "metro" else engine.bus
    nearby = []

    for stop in dataset["stops"].values():
        location_type = str(stop.get("location_type", "0") or "0")

        # Metro parent stations (1) and entrances (2) are not boarding platforms.
        # Metro platform records use location_type 0.
        if transport == "metro" and location_type != "0":
            continue

        # Bus feeds may omit location_type; include ordinary stops only.
        if transport == "bus" and location_type not in ("", "0"):
            continue

        try:
            stop_lat = float(stop["stop_lat"])
            stop_lon = float(stop["stop_lon"])
        except (KeyError, TypeError, ValueError):
            continue

        distance = calculate_distance_km(
            latitude, longitude, stop_lat, stop_lon
        )

        if distance <= radius_km:
            nearby.append({
                "transport": transport,
                "stop_id": stop["stop_id"],
                "stop_name": stop.get("stop_name", ""),
                "latitude": stop_lat,
                "longitude": stop_lon,
                "distance_km": round(distance, 3),
                "parent_station": stop.get("parent_station", ""),
                "platform_code": stop.get("platform_code", "")
            })

    nearby.sort(key=lambda item: item["distance_km"])
    return nearby[:max(1, int(limit))]

# ==========================================
# GLOBAL GTFS TIME FORMATTER
# ==========================================
def format_gtfs_time(value):
    """Format GTFS seconds (which may exceed 24 hours) as HH:MM:SS."""
    if value is None:
        return None
    value = int(value)
    hours = value // 3600
    minutes = (value % 3600) // 60
    seconds = value % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


# ==========================================
# BUS + METRO FALLBACK JOURNEY PLANNER
# ==========================================
def find_bus_metro_recommendation(engine, origin, destination):
    """
    Generic Bus + Metro fallback:
    1. Find nearby bus stops for the origin.
    2. Find active bus trips from those stops.
    3. Find bus stops near every Metro station.
    4. Check whether Metro can continue to the destination.
    5. Return the best available connection.
    """

    print("\n========== BUS + METRO DEBUG ==========")
    print("Origin:", origin)
    print("Destination:", destination)

    origin_location = get_coordinates(origin)

    if not origin_location:
        raise ValueError("Starting location could not be found.")

    if not resolve_metro_platforms(engine, destination):
        raise ValueError(
            f"Metro destination station not found: {destination}"
        )

    nearby_origin_stops = find_nearby_transit_stops(
        engine,
        origin_location["latitude"],
        origin_location["longitude"],
        "bus",
        radius_km=3.0,
        limit=1000
    )

    print("Origin coordinates:", origin_location)
    print("Nearby origin bus stops:", len(nearby_origin_stops))
    print("Nearest origin bus stops:", [
        (item.get("stop_name"), item.get("distance_km"))
        for item in nearby_origin_stops[:10]
    ])

    if not nearby_origin_stops:
        print("STOP: No bus stops found within 3 km of origin.")
        print("======================================\n")
        return None

    origin_stop_lookup = {
        stop["stop_id"]: stop
        for stop in nearby_origin_stops
    }

    origin_stop_ids = list(origin_stop_lookup)

    # Use services operating on today's service date.
    # Do not restrict buses to departures after the current clock time.
    current_time = get_current_time()
    active_bus_services = set(
        get_active_services(
            engine, "bus", current_time
        )["active_services"]
    )

    print("Active bus services:", len(active_bus_services))
    if not active_bus_services:
        print("STOP: No active bus services for today's service date.")
        print("======================================\n")
        return None

    # Group Metro platforms by parent station.
    metro_stations = {}

    for stop in engine.metro["stops"].values():

        if str(stop.get("location_type", "0") or "0") != "0":
            continue

        parent_id = stop.get("parent_station") or stop["stop_id"]
        parent = engine.metro["stops"].get(parent_id, stop)

        try:
            latitude = float(stop["stop_lat"])
            longitude = float(stop["stop_lon"])
        except (KeyError, TypeError, ValueError):
            continue

        station = metro_stations.setdefault(
            parent_id,
            {
                "name": parent.get(
                    "stop_name",
                    stop.get("stop_name", "")
                ),
                "coordinates": []
            }
        )

        station["coordinates"].append(
            (latitude, longitude)
        )

    station_points = []

    for station_id, station in metro_stations.items():

        coordinates = station["coordinates"]

        if not coordinates or not station["name"]:
            continue

        station_points.append({
            "station_id": station_id,
            "station_name": station["name"],
            "latitude": sum(p[0] for p in coordinates) / len(coordinates),
            "longitude": sum(p[1] for p in coordinates) / len(coordinates)
        })

    print("Metro stations mapped:", len(station_points))
    if not station_points:
        print("STOP: No usable Metro station coordinates.")
        print("======================================\n")
        return None

    # Map each bus stop to its nearest Metro station.
    bus_to_station = {}

    for bus_stop in engine.bus["stops"].values():

        if str(bus_stop.get("location_type", "0") or "0") not in ("", "0"):
            continue

        try:
            bus_lat = float(bus_stop["stop_lat"])
            bus_lon = float(bus_stop["stop_lon"])
        except (KeyError, TypeError, ValueError):
            continue

        best_station = None
        best_distance = 30.0

        for station in station_points:

            distance = calculate_distance_km(
                bus_lat,
                bus_lon,
                station["latitude"],
                station["longitude"]
            )

            if distance < best_distance:
                best_distance = distance
                best_station = station

        if best_station:
            station_distance = calculate_distance_km(
                origin_location["latitude"],
                origin_location["longitude"],
                best_station["latitude"],
                best_station["longitude"]
            )

            bus_to_station[bus_stop["stop_id"]] = {
                "station_name": best_station["station_name"],
                "distance_km": round(best_distance, 3),
                "origin_station_distance_km": round(
                    station_distance, 3
                )
            }

    print("Bus stops mapped to Metro stations:", len(bus_to_station))
    if not bus_to_station:
        print("STOP: No bus stops could be matched to Metro stations.")
        print("======================================\n")
        return None

    placeholders = ",".join("?" for _ in origin_stop_ids)

    sql = f"""
        SELECT
            a.trip_id,
            a.stop_id AS origin_stop_id,
            a.stop_sequence AS origin_sequence,
            a.departure_seconds AS bus_departure,
            b.stop_id AS interchange_stop_id,
            b.stop_sequence AS interchange_sequence,
            b.arrival_seconds AS bus_arrival
        FROM stop_times a
        JOIN stop_times b
          ON b.transport = a.transport
         AND b.trip_id = a.trip_id
         AND b.stop_sequence > a.stop_sequence
        WHERE a.transport = 'bus'
          AND a.stop_id IN ({placeholders})
          AND a.departure_seconds IS NOT NULL
          AND b.arrival_seconds IS NOT NULL
          AND b.arrival_seconds >= a.departure_seconds
        ORDER BY (b.arrival_seconds - a.departure_seconds) ASC
        LIMIT 50000
    """

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        bus_rows = connection.execute(
            sql,
            tuple(origin_stop_ids)
        ).fetchall()
    finally:
        connection.close()

    print("Bus timetable rows from nearby origin stops:", len(bus_rows))

    bus_trips = engine.bus["trips"]
    bus_routes = engine.bus["routes"]
    bus_stops = engine.bus["stops"]

    candidates = []
    metro_cache = {}

    for row in bus_rows:

        trip = bus_trips.get(row["trip_id"])

        if not trip:
            continue

        if trip.get("service_id") not in active_bus_services:
            continue

        interchange = bus_to_station.get(
            row["interchange_stop_id"]
        )

        if not interchange:
            continue

        station_name = interchange["station_name"]

        if station_name not in metro_cache:
            try:
                metro_cache[station_name] = (
                    find_direct_metro_journeys(
                      engine,
                      station_name,
                      destination,
                      limit=1,
                      include_past_departures=True
                  )
                    )
                
            except ValueError:
                metro_cache[station_name] = []

        metro_journeys = metro_cache[station_name]

        if not metro_journeys:
            continue

        origin_nearby = origin_stop_lookup.get(
            row["origin_stop_id"]
        )

        if not origin_nearby:
            continue

        origin_stop = bus_stops.get(
            row["origin_stop_id"], {}
        )

        interchange_stop = bus_stops.get(
            row["interchange_stop_id"], {}
        )

        route_id = trip.get("route_id", "")
        route = bus_routes.get(route_id, {})

        bus_number = (
            str(route.get("route_short_name", "")).strip()
            or str(route.get("route_long_name", "")).strip()
            or str(route_id)
        )

        stops_count = (
            int(row["interchange_sequence"])
            - int(row["origin_sequence"])
        )

        metro_journey = metro_journeys[0]

        bus_duration_seconds = max(
            0,
            int(row["bus_arrival"]) - int(row["bus_departure"])
        )

        bus_duration_minutes = round(
            bus_duration_seconds / 60, 1
        )

        metro_duration = float(
            metro_journey.get("duration_minutes") or 0
        )

        score = (
            bus_duration_minutes
            + stops_count * 0.5
            + float(origin_nearby["distance_km"]) * 10
            + float(interchange["distance_km"]) * 10
            + metro_duration
        )

        candidates.append({
            "station_distance": interchange[
                "origin_station_distance_km"
            ],
            "score": score,
            "transport": "bus_metro",
            "journey_type": "bus_metro",
            "origin": origin,
            "destination": destination,

            "bus_leg": {
                "transport": "bus",
                "trip_id": row["trip_id"],
                "route_id": route_id,
                "bus_number": bus_number,
                "route_name": route.get("route_long_name", ""),
                "origin_stop_id": row["origin_stop_id"],
                "destination_stop_id": row["interchange_stop_id"],
                "origin_stop_name": origin_stop.get("stop_name", ""),
                "destination_stop_name": interchange_stop.get(
                    "stop_name", ""
                ),
                "stops_count": stops_count,
                "departure_time": format_gtfs_time(
                    int(row["bus_departure"])
                ),
                "arrival_time": format_gtfs_time(
                    int(row["bus_arrival"])
                ),
                "duration_minutes": bus_duration_minutes,
                "timing_reliable": True,
                "timing_note": (
                    "Scheduled GTFS timetable; not live bus tracking."
                ),
                "origin_walk_km": round(
                    float(origin_nearby["distance_km"]), 2
                ),
                "interchange_walk_km": round(
                    float(interchange["distance_km"]), 2
                )
            },

            "interchange_station": station_name,
            "metro_leg": metro_journey,
            "estimated_bus_stops": stops_count
        })

    print("Valid Bus + Metro candidates:", len(candidates))
    if not candidates:
        print("STOP: No bus timetable candidate connected to a valid Metro journey.")
        print("======================================\n")
        return None

    candidates.sort(
        key=lambda item: item["score"]
    )

    best = candidates[0]
    print("BEST BUS NUMBER:", best.get("bus_leg", {}).get("bus_number"))
    print("BEST INTERCHANGE:", best.get("interchange_station"))
    print("======================================\n")

    best.pop("score", None)
    best.pop("station_distance", None)

    return best
# ==========================================
# BUS + METRO RECOMMENDATION API
# ==========================================

@app.route(
    "/api/transit/bus-metro-recommendation",
    methods=["POST"]
)
def bus_metro_recommendation_api():

    data = request.get_json(silent=True) or {}

    origin = str(data.get("origin", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not origin or not destination:
        return jsonify({
            "error": "Please provide origin and destination."
        }), 400

    if origin.casefold() == destination.casefold():
        return jsonify({
            "error": "Origin and destination must be different."
        }), 400

    try:
        journey = find_bus_metro_recommendation(
            transit_engine,
            origin,
            destination
        )

        if not journey:
            return jsonify({
                "transport": "bus_metro",
                "origin": origin,
                "destination": destination,
                "journey_count": 0,
                "journey": None,
                "message": "No Bus + Metro alternative was found."
            }), 200

        return jsonify({
            "transport": "bus_metro",
            "origin": origin,
            "destination": destination,
            "journey_count": 1,
            "journey": journey,
            "message": (
                "No direct Metro route available. "
                "Here is the fastest Bus + Metro alternative."
            ),
            "data_note": (
                "The bus boarding stop, bus trip sequence, Ameerpet "
                "interchange stop and Metro journey are checked against GTFS. "
                "Live bus departure and transfer timing are not verified."
            )
        })

    except ValueError as error:
        return jsonify({
            "error": str(error)
        }), 400

    except (sqlite3.Error, OSError, requests.RequestException) as error:
        app.logger.exception(
            "Bus + Metro recommendation failed"
        )
        return jsonify({
            "error": f"Bus + Metro search failed: {error}"
        }), 500

# ==========================================
# NEARBY TRANSIT STOPS API
# ==========================================

@app.route("/api/transit/nearby", methods=["POST"])
def nearby_transit_api():

    data = request.get_json(silent=True) or {}

    try:
        latitude = float(data.get("latitude"))
        longitude = float(data.get("longitude"))

        transport = str(
            data.get("transport", "all")
        ).strip().lower()

        radius_km = float(data.get("radius_km", 3))
        limit = int(data.get("limit", 10))

        if not (-90 <= latitude <= 90):
            raise ValueError("Invalid latitude.")

        if not (-180 <= longitude <= 180):
            raise ValueError("Invalid longitude.")

        if transport not in ("bus", "metro", "all"):
            raise ValueError("Transport must be bus, metro or all.")

        if not (0 < radius_km <= 20):
            raise ValueError("Radius must be between 0 and 20 km.")

        if not (1 <= limit <= 50):
            raise ValueError("Limit must be between 1 and 50.")

        transports = (
            ["bus", "metro"]
            if transport == "all"
            else [transport]
        )

        nearby_stops = []

        for mode in transports:

            stops = find_nearby_transit_stops(
                transit_engine,
                latitude,
                longitude,
                mode,
                radius_km,
                limit
            )

            nearby_stops.extend(stops)

        nearby_stops.sort(
            key=lambda stop: stop["distance_km"]
        )

        return jsonify({
            "message": "Nearby transit stops found.",
            "transport": transport,
            "origin": {
                "latitude": latitude,
                "longitude": longitude
            },
            "radius_km": radius_km,
            "total_stops": len(nearby_stops),
            "stops": nearby_stops,
            "distance_note": (
                "Distances are straight-line estimates, "
                "not walking-route distances."
            )
        })

    except (ValueError, TypeError) as error:

        return jsonify({
            "error": str(error)
        }), 400

    except Exception as error:

        app.logger.exception("Nearby transit search failed")

        return jsonify({
            "error": "Unable to find nearby transit stops."
        }), 500


# ==========================================
# TRANSIT TRIP SEQUENCE API
# ==========================================

def get_trip_stop_sequence(engine, transport, trip_id):

    if transport not in ("metro", "bus"):
        raise ValueError("Transport must be 'metro' or 'bus'.")

    dataset = (
        engine.metro if transport == "metro"
        else engine.bus
    )

    trip = dataset["trips"].get(trip_id)

    if not trip:
        return None

    route = dataset["routes"].get(
        trip.get("route_id"), {}
    )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        rows = connection.execute("""
            SELECT
                stop_id,
                stop_sequence,
                arrival_seconds,
                departure_seconds
            FROM stop_times
            WHERE transport = ?
              AND trip_id = ?
            ORDER BY stop_sequence
        """, (transport, trip_id)).fetchall()
    finally:
        connection.close()

    stops = []

    for row in rows:

        stop = dataset["stops"].get(row["stop_id"], {})

        arrival = row["arrival_seconds"]
        departure = row["departure_seconds"]

        stops.append({
            "stop_id": row["stop_id"],
            "stop_name": stop.get("stop_name", "Unknown stop"),
            "latitude": stop.get("stop_lat"),
            "longitude": stop.get("stop_lon"),
            "stop_sequence": row["stop_sequence"],
            "arrival_time": (
                f"{arrival // 3600:02d}:"
                f"{(arrival % 3600) // 60:02d}:"
                f"{arrival % 60:02d}"
            ),
            "departure_time": (
                f"{departure // 3600:02d}:"
                f"{(departure % 3600) // 60:02d}:"
                f"{departure % 60:02d}"
            )
        })

    return {
        "transport": transport,
        "trip_id": trip_id,
        "route_id": trip.get("route_id"),
        "route_name": route.get("route_long_name", ""),
        "trip_name": trip.get("trip_short_name", ""),
        "trip_headsign": trip.get("trip_headsign", ""),
        "total_stops": len(stops),
        "stops": stops
    }


@app.route("/api/transit/trip-stops", methods=["POST"])
def transit_trip_stops_api():

    data = request.get_json(silent=True) or {}

    transport = str(data.get("transport", "")).strip().lower()
    trip_id = str(data.get("trip_id", "")).strip()

    if transport not in ("metro", "bus"):
        return jsonify({
            "error": "Transport must be metro or bus."
        }), 400

    if not trip_id:
        return jsonify({
            "error": "Please provide a trip_id."
        }), 400

    try:
        result = get_trip_stop_sequence(
            transit_engine, transport, trip_id
        )

        if result is None:
            return jsonify({
                "error": "Trip not found."
            }), 404

        return jsonify({
            "message": "Trip sequence retrieved successfully.",
            "trip": result
        })

    except (sqlite3.Error, OSError, ValueError) as error:
        app.logger.exception("Trip sequence lookup failed")
        return jsonify({
            "error": f"Trip lookup failed: {error}"
        }), 500

# ==========================================
# METRO DIRECT JOURNEY PLANNER
# ==========================================

def normalize_metro_station_name(name):
    """Normalize Metro station names for reliable matching."""

    key = "".join(
        char for char in str(name).casefold()
        if char.isalnum()
    )

    aliases = {
        "lbnagarstation": "lbnagar",
        "hitechcity": "hiteccity",
        "jntu": "jntucollege",
        "kphb": "kphbcolony",
    }

    return aliases.get(key, key)


def resolve_metro_platforms(engine, station_name):
    """Find all boarding platforms belonging to a Metro station."""

    wanted = normalize_metro_station_name(station_name)

    matches = []
    metro_stops = engine.metro["stops"]

    for stop in metro_stops.values():

        name = normalize_metro_station_name(
            stop.get("stop_name", "")
        )

        if name != wanted:
            continue

        location_type = str(
            stop.get("location_type", "0") or "0"
        )

        if location_type == "0":
            matches.append(stop["stop_id"])

        elif location_type == "1":

            parent_id = stop["stop_id"]

            for child in metro_stops.values():

                if child.get("parent_station") == parent_id:

                    child_type = str(
                        child.get("location_type", "0") or "0"
                    )

                    if child_type == "0":
                        matches.append(child["stop_id"])

    return sorted(set(matches))



@app.route("/api/transit/metro-station-names", methods=["GET"])
def metro_station_names_api():
    """Return exact Metro stop names loaded from the GTFS feed."""
    names = sorted({
        stop.get("stop_name", "")
        for stop in transit_engine.metro["stops"].values()
        if stop.get("stop_name")
    })
    return jsonify({"station_names": names})


def format_metro_time(seconds):
    """Format GTFS seconds as HH:MM:SS."""
    seconds = int(seconds)
    return (
        f"{seconds // 3600:02d}:"
        f"{(seconds % 3600) // 60:02d}:"
        f"{seconds % 60:02d}"
    )


def find_direct_metro_journeys(
    engine, origin, destination, limit=20,
    include_past_departures=False
):
    """Find scheduled direct Metro trips between two named stations."""
    origin_platforms = resolve_metro_platforms(engine, origin)
    destination_platforms = resolve_metro_platforms(engine, destination)

    if not origin_platforms:
        raise ValueError(f"Metro origin station not found: {origin}")
    if not destination_platforms:
        raise ValueError(f"Metro destination station not found: {destination}")

    current_time = get_current_time()
    active_services = set(
        get_active_services(engine, "metro", current_time)["active_services"]
    )
    if not active_services:
        return []

    current_seconds = (
        current_time.hour * 3600
        + current_time.minute * 60
        + current_time.second
    )

    placeholders_origin = ",".join("?" for _ in origin_platforms)
    placeholders_destination = ",".join("?" for _ in destination_platforms)

    sql = f"""
        SELECT
            start.trip_id,
            start.stop_id AS origin_platform_id,
            start.stop_sequence AS origin_sequence,
            start.departure_seconds AS departure_seconds,
            finish.stop_id AS destination_platform_id,
            finish.stop_sequence AS destination_sequence,
            finish.arrival_seconds AS arrival_seconds
        FROM stop_times AS start
        JOIN stop_times AS finish
          ON finish.transport = start.transport
         AND finish.trip_id = start.trip_id
         AND finish.stop_sequence > start.stop_sequence
        WHERE start.transport = 'metro'
          AND start.stop_id IN ({placeholders_origin})
          AND finish.stop_id IN ({placeholders_destination})
          AND (? = 1 OR start.departure_seconds >= ?)
          AND finish.arrival_seconds >= start.departure_seconds
          AND finish.arrival_seconds - start.departure_seconds <= 7200
        ORDER BY start.departure_seconds
        LIMIT 2000
    """

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            sql,
            tuple(origin_platforms)
            + tuple(destination_platforms)
            + (
                1 if include_past_departures else 0,
                current_seconds
            )
        ).fetchall()
    finally:
        connection.close()

    journeys = []
    for row in rows:
        trip = engine.metro["trips"].get(row["trip_id"])
        if not trip or trip.get("service_id") not in active_services:
            continue

        route = engine.metro["routes"].get(trip.get("route_id"), {})
        departure = int(row["departure_seconds"])
        arrival = int(row["arrival_seconds"])
        journeys.append({
            "transport": "metro",
            "trip_id": row["trip_id"],
            "route_id": trip.get("route_id"),
            "route_name": route.get("route_long_name", ""),
            "trip_name": trip.get("trip_short_name", ""),
            "trip_headsign": trip.get("trip_headsign", ""),
            "origin": origin,
            "destination": destination,
            "origin_platform_id": row["origin_platform_id"],
            "destination_platform_id": row["destination_platform_id"],
            "departure_time": format_metro_time(departure),
            "arrival_time": format_metro_time(arrival),
            "duration_minutes": round((arrival - departure) / 60, 1),
            "stops_count": int(row["destination_sequence"]) - int(row["origin_sequence"])
        })

        if len(journeys) >= limit:
            break

    return journeys

# ==========================================
# METRO ONE-TRANSFER JOURNEY PLANNER
# ==========================================

def find_metro_transfer_journeys(
    engine, origin, destination, limit=20
):
    """Find Metro journeys requiring one interchange."""

    origin_platforms = resolve_metro_platforms(engine, origin)
    destination_platforms = resolve_metro_platforms(engine, destination)

    if not origin_platforms:
        raise ValueError(f"Metro origin station not found: {origin}")

    if not destination_platforms:
        raise ValueError(f"Metro destination station not found: {destination}")

    current_time = get_current_time()

    active_services = set(
        get_active_services(
            engine, "metro", current_time
        )["active_services"]
    )

    if not active_services:
        return []

    current_seconds = (
        current_time.hour * 3600
        + current_time.minute * 60
        + current_time.second
    )

    stops = engine.metro["stops"]

    # Group platforms belonging to the same parent station.
    station_groups = {}
    station_names = {}

    for stop in stops.values():
        stop_id = stop["stop_id"]
        parent_id = stop.get("parent_station") or stop_id

        station_groups[stop_id] = parent_id

        parent = stops.get(parent_id, stop)
        station_names[parent_id] = parent.get(
            "stop_name", stop.get("stop_name", "")
        )

    def get_segments(start_platforms, destination_platforms=None):
        params = list(start_platforms)

        sql = """
            SELECT
                a.trip_id,
                a.stop_id AS from_platform,
                a.departure_seconds,
                b.stop_id AS to_platform,
                b.arrival_seconds,
                b.stop_sequence - a.stop_sequence AS stops_count
            FROM stop_times a
            JOIN stop_times b
              ON b.transport = a.transport
             AND b.trip_id = a.trip_id
             AND b.stop_sequence > a.stop_sequence
            WHERE a.transport = 'metro'
              AND a.stop_id IN ({})
              AND a.departure_seconds >= ?
              AND b.arrival_seconds >= a.departure_seconds
              AND b.arrival_seconds - a.departure_seconds <= 7200
        """.format(",".join("?" for _ in start_platforms))

        params.append(current_seconds)

        if destination_platforms:
            sql += """
              AND b.stop_id IN ({})
            """.format(",".join("?" for _ in destination_platforms))
            params.extend(destination_platforms)

        sql += """
            ORDER BY a.departure_seconds
            LIMIT 5000
        """

        connection = sqlite3.connect(DB_PATH)
        connection.row_factory = sqlite3.Row

        try:
            rows = connection.execute(sql, params).fetchall()
        finally:
            connection.close()

        results = []

        for row in rows:
            trip = engine.metro["trips"].get(row["trip_id"])

            if not trip:
                continue

            if trip.get("service_id") not in active_services:
                continue

            route = engine.metro["routes"].get(
                trip.get("route_id"), {}
            )

            results.append({
                "trip_id": row["trip_id"],
                "route_id": trip.get("route_id"),
                "route_name": route.get("route_long_name", ""),
                "trip_headsign": trip.get("trip_headsign", ""),
                "from_platform": row["from_platform"],
                "to_platform": row["to_platform"],
                "departure_seconds": int(row["departure_seconds"]),
                "arrival_seconds": int(row["arrival_seconds"]),
                "stops_count": int(row["stops_count"])
            })

        return results

    first_legs = get_segments(origin_platforms)
    second_legs = get_segments(
        list(set(station_groups.keys()) - set(origin_platforms)),
        destination_platforms
    )

    second_by_station = {}

    for leg in second_legs:
        station_id = station_groups.get(leg["from_platform"])

        if station_id:
            second_by_station.setdefault(
                station_id, []
            ).append(leg)

    journeys = []

    origin_groups = {
        station_groups.get(platform)
        for platform in origin_platforms
    }

    destination_groups = {
        station_groups.get(platform)
        for platform in destination_platforms
    }

    for first in first_legs:

        interchange_id = station_groups.get(
            first["to_platform"]
        )

        if not interchange_id:
            continue

        if interchange_id in origin_groups:
            continue

        if interchange_id in destination_groups:
            continue

        for second in second_by_station.get(interchange_id, []):

            # A transfer must use a different train trip.
            if first["trip_id"] == second["trip_id"]:
                continue

            wait_seconds = (
                second["departure_seconds"]
                - first["arrival_seconds"]
            )

            # Allow a practical scheduled transfer window.
            if not 180 <= wait_seconds <= 1800:
                continue

            total_seconds = (
                second["arrival_seconds"]
                - first["departure_seconds"]
            )

            if total_seconds <= 0 or total_seconds > 10800:
                continue

            journeys.append({
                "transport": "metro",
                "journey_type": "one_transfer",
                "origin": origin,
                "destination": destination,
                "interchange": station_names.get(
                    interchange_id, "Interchange"
                ),
                "departure_time": format_metro_time(
                    first["departure_seconds"]
                ),
                "arrival_time": format_metro_time(
                    second["arrival_seconds"]
                ),
                "duration_minutes": round(
                    total_seconds / 60, 1
                ),
                "transfer_wait_minutes": round(
                    wait_seconds / 60, 1
                ),
                "stops_count": (
                    first["stops_count"]
                    + second["stops_count"]
                ),
                "legs": [
                    {
                        "trip_id": first["trip_id"],
                        "route_id": first["route_id"],
                        "route_name": first["route_name"],
                        "trip_headsign": first["trip_headsign"],
                        "origin_platform_id": first["from_platform"],
                        "destination_platform_id": first["to_platform"],
                        "departure_time": format_metro_time(
                            first["departure_seconds"]
                        ),
                        "arrival_time": format_metro_time(
                            first["arrival_seconds"]
                        ),
                        "stops_count": first["stops_count"]
                    },
                    {
                        "trip_id": second["trip_id"],
                        "route_id": second["route_id"],
                        "route_name": second["route_name"],
                        "trip_headsign": second["trip_headsign"],
                        "origin_platform_id": second["from_platform"],
                        "destination_platform_id": second["to_platform"],
                        "departure_time": format_metro_time(
                            second["departure_seconds"]
                        ),
                        "arrival_time": format_metro_time(
                            second["arrival_seconds"]
                        ),
                        "stops_count": second["stops_count"]
                    }
                ]
            })

    journeys.sort(
        key=lambda item: (
            item["duration_minutes"],
            item["departure_time"]
        )
    )

    return journeys[:limit]


@app.route("/api/transit/metro-transfer-journeys", methods=["POST"])
def metro_transfer_journeys_api():

    data = request.get_json(silent=True) or {}

    origin = str(data.get("origin", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not origin or not destination:
        return jsonify({
            "error": "Please provide both Metro stations."
        }), 400

    if origin.casefold() == destination.casefold():
        return jsonify({
            "error": "Origin and destination must be different."
        }), 400

    try:
        journeys = find_metro_transfer_journeys(
            transit_engine,
            origin,
            destination,
            limit=20
        )

        return jsonify({
            "transport": "metro",
            "journey_type": "one_transfer",
            "origin": origin,
            "destination": destination,
            "journey_count": len(journeys),
            "journeys": journeys,
            "data_note": (
                "Scheduled GTFS timetable, not live train tracking. "
                "Transfer waiting time is estimated from scheduled times."
            )
        })

    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    except (sqlite3.Error, OSError) as error:
        app.logger.exception("Metro transfer search failed")
        return jsonify({
            "error": f"Metro transfer search failed: {error}"
        }), 500


@app.route("/api/transit/metro-journeys", methods=["POST"])
def metro_journeys_api():
    data = request.get_json(silent=True) or {}
    origin = str(data.get("origin", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not origin or not destination:
        return jsonify({"error": "Please provide both origin and destination stations."}), 400
    if origin.casefold() == destination.casefold():
        return jsonify({"error": "Origin and destination stations must be different."}), 400

    try:
        journeys = find_direct_metro_journeys(
            transit_engine, origin, destination, limit=20
        )
        return jsonify({
            "transport": "metro",
            "origin": origin,
            "destination": destination,
            "current_time": get_current_time().isoformat(),
            "journey_count": len(journeys),
            "journeys": journeys,
            "data_note": "Scheduled GTFS timetable; not live train tracking. Only direct Metro trips are included; transfers are not included."
        })
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    except (sqlite3.Error, OSError) as error:
        app.logger.exception("Metro journey search failed")
        return jsonify({"error": f"Metro journey search failed: {error}"}), 500


# ==========================================
# BUS DIRECT JOURNEY PLANNER
# ==========================================

def resolve_bus_stops(engine, stop_name):
    """Find Bus stops by name, or by nearby location when an address is entered."""

    wanted = " ".join(str(stop_name).lower().split())
    stops = engine.bus["stops"]

    # First try exact stop-name matching.
    exact_matches = [
        stop_id
        for stop_id, stop in stops.items()
        if " ".join(stop.get("stop_name", "").lower().split()) == wanted
    ]

    if exact_matches:
        return exact_matches

    # Then try partial stop-name matching.
    partial_matches = [
        stop_id
        for stop_id, stop in stops.items()
        if wanted in " ".join(
            stop.get("stop_name", "").lower().split()
        )
    ]

    if partial_matches:
        return partial_matches[:30]

    # If the input is an address/locality, find nearby GTFS Bus stops.
    location = get_coordinates(stop_name)

    if not location:
        return []

    nearby_stops = find_nearby_transit_stops(
        engine,
        location["latitude"],
        location["longitude"],
        "bus",
        radius_km=3.0,
        limit=15
    )

    return [
        stop["stop_id"]
        for stop in nearby_stops
    ]




def find_direct_bus_journeys(engine, origin, destination, limit=20):
    """Find direct GTFS bus trips and rank them by scheduled journey duration."""

    origin_stops = resolve_bus_stops(engine, origin)
    destination_stops = resolve_bus_stops(engine, destination)

    if not origin_stops:
        raise ValueError(f"Bus origin stop not found: {origin}")
    if not destination_stops:
        raise ValueError(f"Bus destination stop not found: {destination}")

    active_services = set(get_active_services(engine, "bus")["active_services"])
    if not active_services:
        return []

    origin_marks = ",".join("?" for _ in origin_stops)
    destination_marks = ",".join("?" for _ in destination_stops)

    sql = f"""
        SELECT
            start.trip_id,
            start.stop_id AS origin_stop_id,
            start.stop_sequence AS origin_sequence,
            start.departure_seconds AS departure_seconds,
            finish.stop_id AS destination_stop_id,
            finish.stop_sequence AS destination_sequence,
            finish.arrival_seconds AS arrival_seconds
        FROM stop_times AS start
        JOIN stop_times AS finish
          ON finish.transport = start.transport
         AND finish.trip_id = start.trip_id
         AND finish.stop_sequence > start.stop_sequence
        WHERE start.transport = 'bus'
          AND start.stop_id IN ({origin_marks})
          AND finish.stop_id IN ({destination_marks})
          AND start.departure_seconds IS NOT NULL
          AND finish.arrival_seconds IS NOT NULL
        LIMIT 30000
    """

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        rows = connection.execute(
            sql, tuple(origin_stops) + tuple(destination_stops)
        ).fetchall()
    finally:
        connection.close()

    def format_gtfs_time(value):
        if value is None:
            return None
        value = int(value)
        hours = value // 3600
        minutes = (value % 3600) // 60
        seconds = value % 60
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"

    journeys = {}
    for row in rows:
        trip = engine.bus["trips"].get(row["trip_id"])
        if not trip or trip.get("service_id") not in active_services:
            continue

        departure_seconds = int(row["departure_seconds"])
        arrival_seconds = int(row["arrival_seconds"])
        duration_seconds = arrival_seconds - departure_seconds
        # Ignore invalid/reversed schedule pairs rather than showing misleading times.
        if duration_seconds < 0:
            continue

        route_id = str(trip.get("route_id", "")).strip()
        route = engine.bus["routes"].get(route_id, {})
        bus_number = (
            str(route.get("route_short_name", "")).strip()
            or str(route.get("route_long_name", "")).strip()
            or route_id
        )

        route_key = (
            bus_number,
            row["origin_stop_id"],
            row["destination_stop_id"]
        )
        origin_stop = engine.bus["stops"].get(row["origin_stop_id"], {})
        destination_stop = engine.bus["stops"].get(row["destination_stop_id"], {})

        journey = {
            "transport": "bus",
            "journey_type": "direct",
            "trip_id": row["trip_id"],
            "route_id": route_id,
            "bus_number": bus_number,
            "route_name": route.get("route_long_name", ""),
            "trip_headsign": trip.get("trip_headsign", ""),
            "origin": origin,
            "destination": destination,
            "origin_stop_id": row["origin_stop_id"],
            "destination_stop_id": row["destination_stop_id"],
            "origin_stop_name": origin_stop.get("stop_name", ""),
            "destination_stop_name": destination_stop.get("stop_name", ""),
            "departure_time": format_gtfs_time(departure_seconds),
            "arrival_time": format_gtfs_time(arrival_seconds),
            "duration_minutes": round(duration_seconds / 60, 1),
            "stops_count": int(row["destination_sequence"]) - int(row["origin_sequence"]),
            "timing_reliable": True,
            "timing_note": "Scheduled GTFS timetable; not live bus tracking."
        }

        previous = journeys.get(route_key)
        if previous is None or journey["duration_minutes"] < previous["duration_minutes"]:
            journeys[route_key] = journey

    result = sorted(
        journeys.values(),
        key=lambda item: (
            item["duration_minutes"],
            item["stops_count"],
            item["bus_number"]
        )
    )
    return result[:limit]


@app.route("/api/transit/bus-journeys", methods=["POST"])
def bus_journeys_api():

    data = request.get_json(silent=True) or {}

    origin = str(data.get("origin", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not origin or not destination:
        return jsonify({
            "error": "Please provide both Bus origin and destination stops."
        }), 400

    if origin.casefold() == destination.casefold():
        return jsonify({
            "error": "Origin and destination stops must be different."
        }), 400

    try:
        journeys = find_direct_bus_journeys(
            transit_engine,
            origin,
            destination,
            limit=20
        )

        return jsonify({
            "transport": "bus",
            "journey_type": "direct",
            "origin": origin,
            "destination": destination,
            "current_time": get_current_time().isoformat(),
            "journey_count": len(journeys),
            "journeys": journeys,
            "data_note": (
                "Scheduled GTFS Bus timetable, not live bus tracking. "
                "Only direct Bus journeys are included."
            )
        })

    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    except (sqlite3.Error, OSError) as error:
        app.logger.exception("Bus journey search failed")
        return jsonify({
            "error": f"Bus journey search failed: {error}"
        }), 500

# ==========================================
# BUS ONE-TRANSFER JOURNEY PLANNER


def find_bus_transfer_journeys(engine, origin, destination, limit=20):
    """Find possible one-transfer Bus routes using nearby interchange stops.

    This uses GTFS route/stop patterns, not reliable live departure predictions.
    The supplied bus feed contains questionable timetable values, so this
    function deliberately does not display or validate transfer times.
    """
    origin_stops = resolve_bus_stops(engine, origin)
    destination_stops = resolve_bus_stops(engine, destination)
    print("\n========== DIRECT BUS DEBUG ==========")
    print("Origin:", origin)
    print("Destination:", destination)
    print("Origin stop IDs:", origin_stops)
    print("Destination stop IDs:", destination_stops)
    print("======================================\n")

    if not origin_stops:
        raise ValueError(f"Bus origin stop not found: {origin}")
    if not destination_stops:
        raise ValueError(f"Bus destination stop not found: {destination}")

    active_services = set(
        get_active_services(engine, "bus")["active_services"]
    )
    if not active_services:
        return []

    origin_marks = ",".join("?" for _ in origin_stops)
    destination_marks = ",".join("?" for _ in destination_stops)

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    try:
        # First leg: every scheduled stop reachable after boarding at origin.
        first_rows = connection.execute(f"""
            SELECT a.trip_id, a.stop_id AS from_stop,
                   b.stop_id AS to_stop,
                   b.stop_sequence - a.stop_sequence AS stops_count
            FROM stop_times a
            JOIN stop_times b
              ON b.transport = a.transport
             AND b.trip_id = a.trip_id
             AND b.stop_sequence > a.stop_sequence
            WHERE a.transport = 'bus'
              AND a.stop_id IN ({origin_marks})
            ORDER BY a.trip_id, a.stop_sequence, b.stop_sequence
            LIMIT 10000
        """, tuple(origin_stops)).fetchall()

        # Second leg: any scheduled stop through to the destination.
        second_rows = connection.execute(f"""
            SELECT a.trip_id, a.stop_id AS from_stop,
                   b.stop_id AS to_stop,
                   b.stop_sequence - a.stop_sequence AS stops_count
            FROM stop_times a
            JOIN stop_times b
              ON b.transport = a.transport
             AND b.trip_id = a.trip_id
             AND b.stop_sequence > a.stop_sequence
            WHERE a.transport = 'bus'
              AND b.stop_id IN ({destination_marks})
            ORDER BY a.trip_id, a.stop_sequence, b.stop_sequence
            LIMIT 10000
        """, tuple(destination_stops)).fetchall()
    finally:
        connection.close()

    stops = engine.bus["stops"]
    trips = engine.bus["trips"]
    routes = engine.bus["routes"]

    # Index second-leg boarding stops into small geographic grid cells.
    # At Hyderabad's latitude, 0.003 degrees is roughly 300 metres.
    cell_size = 0.003
    second_grid = {}
    for row in second_rows:
        trip = trips.get(row["trip_id"])
        if not trip or trip.get("service_id") not in active_services:
            continue
        stop = stops.get(row["from_stop"], {})
        try:
            lat = float(stop["stop_lat"])
            lon = float(stop["stop_lon"])
        except (KeyError, TypeError, ValueError):
            continue
        cell = (int(lat / cell_size), int(lon / cell_size))
        second_grid.setdefault(cell, []).append((row, lat, lon))

    journeys = []
    seen = set()

    for first in first_rows:
        first_trip = trips.get(first["trip_id"])
        if not first_trip or first_trip.get("service_id") not in active_services:
            continue

        first_stop = stops.get(first["to_stop"], {})
        try:
            first_lat = float(first_stop["stop_lat"])
            first_lon = float(first_stop["stop_lon"])
        except (KeyError, TypeError, ValueError):
            continue

        cell_lat = int(first_lat / cell_size)
        cell_lon = int(first_lon / cell_size)

        for dlat in (-1, 0, 1):
            for dlon in (-1, 0, 1):
                candidates = second_grid.get(
                    (cell_lat + dlat, cell_lon + dlon), []
                )
                for second, second_lat, second_lon in candidates:
                    if first["trip_id"] == second["trip_id"]:
                        continue

                    distance_km = calculate_distance_km(
                        first_lat, first_lon, second_lat, second_lon
                    )
                    if distance_km > 0.3:
                        continue

                    second_trip = trips.get(second["trip_id"])
                    if not second_trip:
                        continue

                    first_route_id = first_trip.get("route_id", "")
                    second_route_id = second_trip.get("route_id", "")
                    if first_route_id == second_route_id:
                        continue
                    first_route = routes.get(first_route_id, {})
                    second_route = routes.get(second_route_id, {})

                    # route_long_name is the actual route label in this feed.
                    first_number = (
                        first_route.get("route_short_name", "").strip()
                        or first_route.get("route_long_name", "").strip()
                        or first_route_id
                    )

                    second_number = (
                        second_route.get("route_short_name", "").strip()
                        or second_route.get("route_long_name", "").strip()
                        or second_route_id
                    )

                    # Show each bus-route combination only once, even if
                    # the same pair can interchange at multiple nearby stops.
                    key = (first_route_id, second_route_id)
                    if key in seen:
                        continue
                    seen.add(key)

                    second_stop = stops.get(second["from_stop"], {})
                    journeys.append({
                        "transport": "bus",
                        "journey_type": "one_transfer",
                        "origin": origin,
                        "destination": destination,
                        "interchange": first_stop.get(
                            "stop_name", "Interchange stop"
                        ),
                        "interchange_boarding_stop": second_stop.get(
                            "stop_name", "Nearby bus stop"
                        ),
                        "interchange_distance_m": round(
                            distance_km * 1000
                        ),
                        "bus_numbers": [first_number, second_number],
                        "legs": [
                            {
                                "trip_id": first["trip_id"],
                                "route_id": first_route_id,
                                "bus_number": first_number,
                                "origin_stop_id": first["from_stop"],
                                "destination_stop_id": first["to_stop"],
                                "origin_stop_name": stops.get(first["from_stop"], {}).get("stop_name", "Boarding stop"),
                                "destination_stop_name": stops.get(first["to_stop"], {}).get("stop_name", "Drop-off stop"),
                                "stops_count": int(first["stops_count"])
                            },
                            {
                                "trip_id": second["trip_id"],
                                "route_id": second_route_id,
                                "bus_number": second_number,
                                "origin_stop_id": second["from_stop"],
                                "destination_stop_id": second["to_stop"],
                                "origin_stop_name": stops.get(second["from_stop"], {}).get("stop_name", "Boarding stop"),
                                "destination_stop_name": stops.get(second["to_stop"], {}).get("stop_name", "Drop-off stop"),
                                "stops_count": int(second["stops_count"])
                            }
                        ],
                        "stops_count": (
                            int(first["stops_count"])
                            + int(second["stops_count"])
                        )
                    })

    journeys.sort(key=lambda item: (
        item["interchange_distance_m"], item["stops_count"]
    ))
    return journeys[:limit]


@app.route("/api/transit/bus-transfer-journeys", methods=["POST"])
def bus_transfer_journeys_api():

    data = request.get_json(silent=True) or {}

    origin = str(data.get("origin", "")).strip()
    destination = str(data.get("destination", "")).strip()

    if not origin or not destination:
        return jsonify({
            "error": "Please provide both Bus origin and destination stops."
        }), 400

    if origin.casefold() == destination.casefold():
        return jsonify({
            "error": "Origin and destination must be different."
        }), 400

    try:
        journeys = find_bus_transfer_journeys(
            transit_engine,
            origin,
            destination,
            limit=20
        )

        return jsonify({
            "transport": "bus",
            "journey_type": "one_transfer",
            "origin": origin,
            "destination": destination,
            "journey_count": len(journeys),
            "journeys": journeys,
            "data_note": (
                "Possible route combinations based on GTFS stop patterns. "
                "Nearby interchange stops are matched geographically. "
                "Departure times and transfer feasibility are not verified."
            )
        })

    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    except (sqlite3.Error, OSError) as error:
        app.logger.exception("Bus transfer search failed")
        return jsonify({
            "error": f"Bus transfer search failed: {error}"
        }), 500

# ==========================================
# TRANSIT API
# ==========================================


# Load GTFS metadata once when the Flask app starts.
transit_engine = TransitEngine()


@app.route("/api/transit/departures", methods=["POST"])
def transit_departures_api():
    data = request.get_json(silent=True) or {}
    transport = str(data.get("transport", "")).strip().lower()
    station = str(data.get("station", "")).strip()

    if transport not in ("metro", "bus"):
        return jsonify({"error": "Transport must be 'metro' or 'bus'."}), 400
    if not station:
        return jsonify({"error": "Please provide a station or stop name."}), 400

    try:
        departures = get_station_departures(
            transit_engine, transport, station, limit=20
        )
        return jsonify({
            "transport": transport,
            "station": station,
            "current_time": get_current_time().isoformat(),
            "departures": departures,
            "data_note": "Scheduled GTFS departures; not live vehicle tracking."
        })
    except (sqlite3.Error, OSError, ValueError) as error:
        app.logger.exception("Transit departure lookup failed")
        return jsonify({"error": f"Transit lookup failed: {error}"}), 500



# ==========================================
# 11. RUN FLASK SERVER
# ==========================================



# ==========================================
# COMMUNITY REPORTS (HACKATHON DEMO)
# ==========================================

COMMUNITY_DB_PATH = os.path.join(os.path.dirname(__file__), "community_reports.db")

def init_community_db():
    with sqlite3.connect(COMMUNITY_DB_PATH) as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS community_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                stop_name TEXT NOT NULL,
                report_type TEXT NOT NULL,
                details TEXT DEFAULT '',
                created_at TEXT NOT NULL
            )
        """)
        connection.commit()

init_community_db()

@app.route("/api/community/reports", methods=["GET", "POST"])
def community_reports_api():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        stop_name = str(data.get("stop_name", "")).strip()[:120]
        report_type = str(data.get("report_type", "")).strip().lower()
        details = str(data.get("details", "")).strip()[:240]
        allowed_types = {"crowded", "delayed", "arrived", "service_issue"}
        if not stop_name or report_type not in allowed_types:
            return jsonify({"error": "Provide a stop name and a valid update type."}), 400
        created_at = datetime.utcnow().replace(microsecond=0).isoformat()
        with sqlite3.connect(COMMUNITY_DB_PATH) as connection:
            cursor = connection.execute(
                "INSERT INTO community_reports (stop_name, report_type, details, created_at) VALUES (?, ?, ?, ?)",
                (stop_name, report_type, details, created_at)
            )
            report_id = cursor.lastrowid
            connection.commit()
        return jsonify({
            "message": "Community update received.",
            "report": {"id": report_id, "stop_name": stop_name, "report_type": report_type,
                       "details": details, "created_at": created_at}
        }), 201

    with sqlite3.connect(COMMUNITY_DB_PATH) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            "SELECT id, stop_name, report_type, details, created_at FROM community_reports ORDER BY id DESC LIMIT 30"
        ).fetchall()
    return jsonify({"reports": [dict(row) for row in rows]})


# ==========================================
# COORDINATE-BASED DIRECTIONS (LAST MILE)
# ==========================================

@app.route("/api/directions-coordinates", methods=["POST"])
def directions_from_coordinates():
    data = request.get_json(silent=True) or {}
    start = data.get("start") or {}
    destination = data.get("destination") or {}
    mode = str(data.get("mode", "walking")).strip().lower()
    try:
        start_location = {
            "latitude": float(start["latitude"]),
            "longitude": float(start["longitude"])
        }
        destination_location = {
            "latitude": float(destination["latitude"]),
            "longitude": float(destination["longitude"])
        }
        if not (-90 <= start_location["latitude"] <= 90 and -180 <= start_location["longitude"] <= 180):
            raise ValueError("Starting coordinates are invalid.")
        if not (-90 <= destination_location["latitude"] <= 90 and -180 <= destination_location["longitude"] <= 180):
            raise ValueError("Destination coordinates are invalid.")
        if mode not in ROUTING_MODES:
            raise ValueError("Invalid travel mode.")
        routes = get_road_route(start_location, destination_location, mode)
        options = [{
            "route_number": index + 1,
            "distance_km": round(route["distance"] / 1000, 2),
            "duration_minutes": round(route["duration"] / 60, 1),
            "geometry": route["geometry"]
        } for index, route in enumerate(routes)]
        return jsonify({"routes": options, "mode": mode})
    except (KeyError, TypeError, ValueError) as error:
        return jsonify({"error": str(error) or "Invalid coordinates."}), 400
    except (requests.RequestException, RuntimeError) as error:
        app.logger.exception("Coordinate directions failed")
        return jsonify({"error": f"Walking route service error: {error}"}), 502


if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )


# ==========================================
# END OF SMART ROUTE PLANNER BACKEND
# ==========================================
