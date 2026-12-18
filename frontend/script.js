// ==========================================
// SMART ROUTE PLANNER
// COMPLETE FRONTEND JAVASCRIPT
// ==========================================


// ==========================================
// 1. HTML ELEMENTS
// ==========================================

const startInput = document.getElementById("start");
const destinationInput = document.getElementById("destination");

const searchButton = document.getElementById("searchBtn");

const startSuggestions = document.getElementById("startSuggestions");
const destinationSuggestions = document.getElementById("destinationSuggestions");

const results = document.getElementById("results");
const mapSection = document.getElementById("mapSection");

const useLocationBtn = document.getElementById("useLocationBtn");
const locationStatus = document.getElementById("locationStatus");

let currentUserLocation = null;
let userLocationMarker = null;

// Live navigation state. GTFS stop coordinates are used for interchange alerts.
let navigationWatchId = null;
let navigationLegs = [];
let navigationAlertIndex = 0;
let navigationActive = false;
let navigationUserMarker = null;
let navigationToastTimer = null;
let navigationDestination = null;
let navigationControls = null;
let navigationStatus = null;
let startNavigationButton = null;
let stopNavigationButton = null;
const NAVIGATION_ALERT_RADIUS_METRES = 450;
const DESTINATION_ALERT_RADIUS_METRES = 250;


// ==========================================
// 2. CONFIGURATION
// ==========================================

const API_BASE = "http://127.0.0.1:5000";

let selectedMode = "car";

const modeButtons = document.querySelectorAll(".mode-btn");

const modeNames = {
    car: "Car",
    motorcycle: "Motorcycle",
    cycling: "Bicycle",
    walking: "Walking",
    bus: "Bus",
    metro: "Metro",
    bus_metro: "Bus + Metro",
    all: "All Transport"
};

const roadModes = ["car", "motorcycle", "cycling", "walking"];
// Convert minutes into a readable duration.
function formatDuration(minutes) {
    const totalMinutes = Math.max(0, Math.round(Number(minutes) || 0));

    const hours = Math.floor(totalMinutes / 60);
    const remainingMinutes = totalMinutes % 60;

    if (hours === 0) {
        return `${remainingMinutes} min`;
    }

    if (remainingMinutes === 0) {
        return `${hours} hr`;
    }

    return `${hours} hr ${remainingMinutes} min`;
}

let routeLayers = [];
let markers = [];

let startTimer;
let destinationTimer;

let startController;
let destinationController;


// ==========================================
// 3. INITIALIZE MAP
// ==========================================

if (typeof L === "undefined") {
    throw new Error("Leaflet did not load. Check your internet connection.");
}

const map = L.map("map", {
    attributionControl: false
}).setView([17.3850, 78.4867], 12);

// Keep the legally required map-data credits, but remove the Leaflet prefix.
L.control.attribution({
    prefix: false,
    position: "bottomright"
}).addTo(map);

const cartoApiKey = window.CARTO_BASEMAPS_KEY || "";

L.tileLayer(
    `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoApiKey)}`,
    {
        attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
        maxZoom: 19
    }
).addTo(map);


// ==========================================
// LIVE NAVIGATION CONTROLS + NOTIFICATIONS
// ==========================================

function createNavigationControls() {
    if (navigationControls) return;

    navigationControls = document.createElement("div");
    navigationControls.className = "navigation-controls";

    navigationStatus = document.createElement("p");
    navigationStatus.className = "navigation-status";
    navigationStatus.textContent = "Select a route, then start live navigation.";

    const actions = document.createElement("div");
    actions.className = "navigation-actions";

    startNavigationButton = document.createElement("button");
    startNavigationButton.type = "button";
    startNavigationButton.className = "navigation-start-btn";
    startNavigationButton.textContent = "▶ Start Navigation";
    startNavigationButton.disabled = true;
    startNavigationButton.addEventListener("click", startLiveNavigation);

    stopNavigationButton = document.createElement("button");
    stopNavigationButton.type = "button";
    stopNavigationButton.className = "navigation-stop-btn";
    stopNavigationButton.textContent = "■ Stop";
    stopNavigationButton.disabled = true;
    stopNavigationButton.addEventListener("click", stopLiveNavigation);

    actions.append(startNavigationButton, stopNavigationButton);
    navigationControls.append(navigationStatus, actions);

    const heading = mapSection.querySelector(".content-section-heading");
    if (heading) heading.after(navigationControls);
    else mapSection.prepend(navigationControls);
}

createNavigationControls();

function showNavigationMessage(title, message) {
    if (navigationStatus) {
        navigationStatus.textContent = `${title}: ${message}`;
    }

    let toast = document.getElementById("navigationToast");
    if (!toast) {
        toast = document.createElement("div");
        toast.id = "navigationToast";
        toast.className = "navigation-toast";
        toast.setAttribute("role", "status");
        document.body.appendChild(toast);
    }

    toast.replaceChildren();
    const strong = document.createElement("strong");
    strong.textContent = title;
    const detail = document.createElement("span");
    detail.textContent = message;
    toast.append(strong, detail);
    toast.classList.add("visible");

    clearTimeout(navigationToastTimer);
    navigationToastTimer = setTimeout(() => toast.classList.remove("visible"), 9000);

    // Browser notifications are optional; the on-page alert always remains available.
    if ("Notification" in window && Notification.permission === "granted") {
        try {
            new Notification(title, { body: message, icon: "" });
        } catch (error) {
            console.info("System notification unavailable:", error);
        }
    }
}

function haversineMetres(lat1, lon1, lat2, lon2) {
    const toRad = value => value * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function stopLiveNavigation(silent = false) {
    if (navigationWatchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(navigationWatchId);
    }
    navigationWatchId = null;
    navigationActive = false;
    if (stopNavigationButton) stopNavigationButton.disabled = true;
    if (startNavigationButton) startNavigationButton.disabled = navigationLegs.length === 0;
    if (navigationStatus && !silent) navigationStatus.textContent = "Live navigation stopped.";
}

function handleNavigationPosition(position) {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const here = L.latLng(latitude, longitude);

    currentUserLocation = { latitude, longitude };

    if (!navigationUserMarker) {
        navigationUserMarker = L.marker(here, {
            icon: L.divIcon({
                className: "live-user-location-icon",
                html: '<span class="live-user-location-pulse"></span><span class="live-user-location-dot"></span>',
                iconSize: [26, 26],
                iconAnchor: [13, 13]
            }),
            zIndexOffset: 1000
        }).addTo(map).bindPopup("Your live location");
    } else {
        navigationUserMarker.setLatLng(here);
    }

    // Keep the map centred on the user's changing GPS position.
    map.setView(here, Math.max(map.getZoom(), 15), { animate: true, duration: 0.45 });

    if (!navigationActive) return;

    // Road routes have no GTFS legs, but can still follow GPS and alert at the destination.
    if (navigationLegs.length === 0 && navigationDestination) {
        const roadDistance = haversineMetres(
            latitude, longitude,
            Number(navigationDestination.latitude),
            Number(navigationDestination.longitude)
        );
        if (roadDistance <= DESTINATION_ALERT_RADIUS_METRES) {
            showNavigationMessage("Destination reached", `You have arrived at ${navigationDestination.name || "your destination"}.`);
            stopLiveNavigation(true);
            if (navigationStatus) navigationStatus.textContent = "Destination reached. Navigation complete.";
        }
        return;
    }

    if (navigationAlertIndex >= navigationLegs.length) return;

    const currentLeg = navigationLegs[navigationAlertIndex];
    const lastStop = currentLeg.stops[currentLeg.stops.length - 1];
    if (!lastStop) return;

    const distance = haversineMetres(
        latitude, longitude,
        Number(lastStop.latitude), Number(lastStop.longitude)
    );

    const isFinalLeg = navigationAlertIndex === navigationLegs.length - 1;
    const alertRadius = isFinalLeg
        ? DESTINATION_ALERT_RADIUS_METRES
        : NAVIGATION_ALERT_RADIUS_METRES;

    if (distance > alertRadius) return;

    if (isFinalLeg) {
        showNavigationMessage(
            "Destination reached",
            `You have arrived at ${lastStop.stop_name || "your destination"}.`
        );
        navigationAlertIndex += 1;
        stopLiveNavigation(true);
        if (navigationStatus) navigationStatus.textContent = "Destination reached. Navigation complete.";
        return;
    }

    const nextLeg = navigationLegs[navigationAlertIndex + 1];
    const currentMode = currentLeg.mode === "bus" ? "bus" : "Metro";
    const nextMode = nextLeg.mode === "bus" ? "bus" : "Metro";
    const nextService = nextLeg.serviceName ? ` (${nextLeg.serviceName})` : "";
    const nextBoarding = nextLeg.stops[0]?.stop_name || lastStop.stop_name || "the interchange";

    let instruction;
    if (currentMode === "bus" && nextMode === "Metro") {
        instruction = `Get ready to leave the bus at ${lastStop.stop_name}. Then enter the Metro station and board${nextService} towards your destination.`;
    } else if (currentMode === "Metro" && nextMode === "Metro") {
        instruction = `Change Metro line at ${lastStop.stop_name}. Board${nextService} from ${nextBoarding}.`;
    } else if (currentMode === "Metro" && nextMode === "bus") {
        instruction = `Exit the Metro at ${lastStop.stop_name} and board bus${nextService} at ${nextBoarding}.`;
    } else {
        instruction = `Get off at ${lastStop.stop_name} and change to the next bus${nextService}.`;
    }

    showNavigationMessage("Interchange approaching", instruction);
    navigationAlertIndex += 1;
}

function startLiveNavigation() {
    if (!navigationLegs.length && !navigationDestination) {
        showNavigationMessage("Route not ready", "Select a route on the map first.");
        return;
    }
    if (!navigator.geolocation) {
        showNavigationMessage("GPS unavailable", "This browser does not support location tracking.");
        return;
    }
    if (navigationActive) return;

    const beginWatching = () => {
        navigationActive = true;
        navigationAlertIndex = 0;
        startNavigationButton.disabled = true;
        stopNavigationButton.disabled = false;
        navigationStatus.textContent = "Live GPS active. The map will follow your location.";

        navigationWatchId = navigator.geolocation.watchPosition(
            handleNavigationPosition,
            error => {
                const messages = {
                    1: "Location permission was denied. Allow location access in your browser.",
                    2: "Your current location is unavailable. Check your device GPS.",
                    3: "GPS request timed out. Move to an area with better signal and try again."
                };
                showNavigationMessage("Location error", messages[error.code] || "Unable to read your location.");
                stopLiveNavigation(true);
            },
            { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
        );
    };

    if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().finally(beginWatching);
    } else {
        beginWatching();
    }
}

function registerNavigationLeg(mode, stops, serviceName) {
    const usableStops = (stops || []).filter(stop =>
        Number.isFinite(Number(stop.latitude)) &&
        Number.isFinite(Number(stop.longitude))
    );
    if (usableStops.length < 2) return;

    navigationLegs.push({ mode, stops: usableStops, serviceName: String(serviceName || "").trim() });
    const finalStop = usableStops[usableStops.length - 1];
    navigationDestination = {
        latitude: Number(finalStop.latitude),
        longitude: Number(finalStop.longitude),
        name: finalStop.stop_name || "your destination"
    };
    if (startNavigationButton) startNavigationButton.disabled = false;
    if (navigationStatus) navigationStatus.textContent = `${navigationLegs.length} journey leg(s) ready. Press Start Navigation when you begin travelling.`;
}


// ==========================================
// 4. MAP VISIBILITY
// ==========================================

function showMap() {

    mapSection.hidden = false;

    requestAnimationFrame(() => {
        map.invalidateSize();
    });

}

function hideMap() {
    mapSection.hidden = true;
}

function clearOldRoutes() {

    stopLiveNavigation(true);
    navigationLegs = [];
    navigationDestination = null;
    navigationAlertIndex = 0;
    if (navigationUserMarker) {
        map.removeLayer(navigationUserMarker);
        navigationUserMarker = null;
    }

    [...routeLayers, ...markers].forEach(layer => {
        map.removeLayer(layer);
    });

    routeLayers = [];
    markers = [];
    selectedRouteGeometry = null;
    selectedRouteEndpoints = null;

}


// ==========================================
// CURRENT USER LOCATION
// ==========================================

useLocationBtn.addEventListener("click", function () {

    if (!navigator.geolocation) {
        locationStatus.textContent =
            "Your browser does not support location access.";
        return;
    }

    useLocationBtn.disabled = true;
    locationStatus.textContent = "Requesting your location permission...";

    navigator.geolocation.getCurrentPosition(
        async function (position) {

            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;

            currentUserLocation = {
                latitude,
                longitude
            };

            try {
                const response = await fetch(
                    `https://photon.komoot.io/reverse/?lat=${latitude}&lon=${longitude}`
                );

                if (!response.ok) {
                    throw new Error("Address lookup failed.");
                }

                const data = await response.json();
                const properties = data.features?.[0]?.properties || {};

                const addressParts = [
                    properties.name,
                    properties.street,
                    properties.suburb,
                    properties.city,
                    properties.state
                ].filter(Boolean);

                const address = [...new Set(addressParts)].join(", ");

                if (!address) {
                    throw new Error("Could not identify your address.");
                }

                startInput.value = address;
                startSuggestions.replaceChildren();

                locationStatus.textContent =
                    "✓ Current location detected successfully.";

                if (userLocationMarker) {
                    map.removeLayer(userLocationMarker);
                }

                userLocationMarker = L.marker([
                    latitude,
                    longitude
                ]).addTo(map);

                userLocationMarker.bindPopup(
                    "Your current location"
                );

            } catch (error) {

                locationStatus.textContent =
                    "Location detected, but address lookup failed. Please enter your starting point manually.";

                console.error("Location lookup error:", error);

            } finally {

                useLocationBtn.disabled = false;

            }
        },

        function (error) {

            const messages = {
                1: "Location permission denied. You can enter your location manually.",
                2: "Your location is currently unavailable.",
                3: "Location request timed out. Please try again."
            };

            locationStatus.textContent =
                messages[error.code] || "Unable to access your location.";

            useLocationBtn.disabled = false;
        },

        {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
        }
    );
});


// ==========================================
// 5. TRANSPORT MODE SELECTION
// ==========================================

modeButtons.forEach(button => {

    button.addEventListener("click", function () {

        selectedMode = this.dataset.mode;

        modeButtons.forEach(btn => {
            btn.classList.remove("active");
        });

        this.classList.add("active");

        hideMap();
        clearOldRoutes();

    });

});


// ==========================================
// 6. METRO STATION NAME NORMALIZATION
// ==========================================

function normalizeMetroStationName(name) {

    const key = name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

    const aliases = {
        "miyapur": "Miyapur",
        "miyapurmetro": "Miyapur",

        "jntuh": "JNTU College",
        "jntu": "JNTU College",

        "kphb": "KPHB Colony",
        "kphbcolony": "KPHB Colony",

        "kukatpally": "Kukatpally",

        "ameerpet": "Ameerpet",
        "ameerpetmetro": "Ameerpet",

        "srnagar": "S. R. Nagar",
        "erragadda": "Erragadda",

        "bharatnagar": "Bharat Nagar",
        "bharatnagara": "Bharat Nagar",

        "moosapet": "Moosapet",
        "musapet": "Moosapet",

        "newmarket": "New Market",
        "malakpet": "Malakpet",

        "mgbusstation": "M. G. Bus Station",

        "lbnagar": "L. B. Nagar",
        "lbnagara": "L. B. Nagar",
        "lbnagarstation": "L. B. Nagar",

        "hiteccity": "HITEC City",
        "hitechcity": "HITEC City",
        "hiteccitymetro": "HITEC City"
    };

    return aliases[key] || name.trim();

}


// ==========================================
// 7. LOCATION AUTOCOMPLETE
// ==========================================

async function findLocations(input, suggestionBox, type) {

    const query = input.value.trim();

    suggestionBox.replaceChildren();

    if (
        document.activeElement !== input ||
        query.length < 2
    ) {
        return;
    }

    if (type === "start" && startController) {
        startController.abort();
    }

    if (type === "destination" && destinationController) {
        destinationController.abort();
    }

    const controller = new AbortController();

    if (type === "start") {
        startController = controller;
    } else {
        destinationController = controller;
    }

    const loading = document.createElement("p");
    loading.textContent = "Searching locations...";
    suggestionBox.appendChild(loading);

    try {

        const url = new URL("https://photon.komoot.io/api/");

        url.searchParams.set("q", query);
        url.searchParams.set("lat", "17.3850");
        url.searchParams.set("lon", "78.4867");
        url.searchParams.set("limit", "5");
        url.searchParams.set("lang", "en");

        const response = await fetch(url, {
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Location search failed");
        }

        const data = await response.json();

        // Ignore outdated results and results for an unfocused input.
        if (
            input.value.trim() !== query ||
            document.activeElement !== input
        ) {
            return;
        }

        suggestionBox.replaceChildren();

        if (!data.features || data.features.length === 0) {
            suggestionBox.textContent = "No locations found.";
            return;
        }

        const heading = document.createElement("p");
        heading.className = "suggestion-heading";
        heading.textContent = "Select your location:";
        suggestionBox.appendChild(heading);

        data.features.forEach(feature => {

            const p = feature.properties;

            const locationParts = [
                p.name,
                p.suburb,
                p.district,
                p.city,
                p.state
            ].filter(Boolean);

            const locationName = [...new Set(locationParts)].join(", ");

            if (!locationName) {
                return;
            }

            const option = document.createElement("button");

            option.type = "button";
            option.className = "suggestion-option";
            option.textContent = locationName;

            // Keep the input focused until the user selects an option.
            option.addEventListener("mousedown", event => {
                event.preventDefault();
            });

            option.addEventListener("click", () => {

                input.value = locationName;
                suggestionBox.replaceChildren();

            });

            suggestionBox.appendChild(option);

        });

    } catch (error) {

        if (error.name !== "AbortError") {

            if (document.activeElement === input) {
                suggestionBox.textContent =
                    "Unable to load suggestions.";
            }

            console.error("Location search error:", error);

        }

    }

}


// ==========================================
// 8. AUTOCOMPLETE INPUT EVENTS
// ==========================================

function scheduleLocationSearch(input, suggestionBox, type) {

    const isStart = type === "start";

    if (isStart) {
        clearTimeout(startTimer);

        if (startController) {
            startController.abort();
        }
    } else {
        clearTimeout(destinationTimer);

        if (destinationController) {
            destinationController.abort();
        }
    }

    suggestionBox.replaceChildren();

    if (
        document.activeElement !== input ||
        input.value.trim().length < 2
    ) {
        return;
    }

    const newTimer = setTimeout(() => {

        findLocations(input, suggestionBox, type);

    }, 400);

    if (isStart) {
        startTimer = newTimer;
    } else {
        destinationTimer = newTimer;
    }

}


// Starting location events.

startInput.addEventListener("input", () => {

    scheduleLocationSearch(
        startInput,
        startSuggestions,
        "start"
    );

});

startInput.addEventListener("focus", () => {

    scheduleLocationSearch(
        startInput,
        startSuggestions,
        "start"
    );

});


// Destination events.

destinationInput.addEventListener("input", () => {

    scheduleLocationSearch(
        destinationInput,
        destinationSuggestions,
        "destination"
    );

});

destinationInput.addEventListener("focus", () => {

    scheduleLocationSearch(
        destinationInput,
        destinationSuggestions,
        "destination"
    );

});


// Hide suggestions when the user leaves an input.

function hideLocationSuggestions(input, suggestionBox, type) {

    if (type === "start") {

        clearTimeout(startTimer);

        if (startController) {
            startController.abort();
        }

    } else {

        clearTimeout(destinationTimer);

        if (destinationController) {
            destinationController.abort();
        }

    }

    suggestionBox.replaceChildren();

}

startInput.addEventListener("blur", () => {

    hideLocationSuggestions(
        startInput,
        startSuggestions,
        "start"
    );

});

destinationInput.addEventListener("blur", () => {

    hideLocationSuggestions(
        destinationInput,
        destinationSuggestions,
        "destination"
    );

});


// ==========================================
// 9. ENTER KEY LOCATION SELECTION
// ==========================================

function selectFirstSuggestion(input, suggestionBox) {

    const firstOption = suggestionBox.querySelector(".suggestion-option");

    if (firstOption) {
        firstOption.click();
        return true;
    }

    return false;

}

startInput.addEventListener("keydown", function (event) {

    if (event.key === "Enter") {

        if (selectFirstSuggestion(startInput, startSuggestions)) {
            event.preventDefault();
        }

    }

});


destinationInput.addEventListener("keydown", function (event) {

    if (event.key === "Enter") {

        if (selectFirstSuggestion(destinationInput, destinationSuggestions)) {
            event.preventDefault();
        }

    }

});


// ==========================================
// 10. SHOW MESSAGE
// ==========================================

function showMessage(message) {

    results.replaceChildren();

    const heading = document.createElement("h2");
    heading.textContent = "Journey Planner";

    const paragraph = document.createElement("p");
    paragraph.textContent = message;

    results.appendChild(heading);
    results.appendChild(paragraph);

}


// ==========================================
// 11. DRAW METRO ROUTE / TRANSFER LEGS
// ==========================================

async function drawMetroLeg(metroLeg, lineColor) {

    const response = await fetch(
        `${API_BASE}/api/transit/trip-stops`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                transport: "metro",
                trip_id: metroLeg.trip_id
            })
        }
    );

    const data = await response.json();

    if (!response.ok || !data.trip || !data.trip.stops) {
        throw new Error(
            data.error || "Unable to load Metro station sequence."
        );
    }

    const allStops = data.trip.stops;

    const originIndex = allStops.findIndex(
        stop => stop.stop_id === metroLeg.origin_platform_id
    );

    const destinationIndex = allStops.findIndex(
        stop => stop.stop_id === metroLeg.destination_platform_id
    );

    if (
        originIndex === -1 ||
        destinationIndex === -1 ||
        originIndex >= destinationIndex
    ) {
        throw new Error("Metro station sequence could not be matched.");
    }

    const journeyStops = allStops.slice(
        originIndex,
        destinationIndex + 1
    );

    const validStops = journeyStops.filter(stop =>
        Number.isFinite(Number(stop.latitude)) &&
        Number.isFinite(Number(stop.longitude))
    );

    if (validStops.length < 2) {
        throw new Error("Metro station coordinates are unavailable.");
    }

    const coordinates = validStops.map(stop => [
        Number(stop.latitude),
        Number(stop.longitude)
    ]);

    registerNavigationLeg(
        "metro",
        validStops,
        metroLeg.route_name || metroLeg.trip_headsign || metroLeg.route_id || "Metro line"
    );

    const metroLine = L.polyline(coordinates, {
        color: lineColor === "#2563eb" ? "#35d9ff" : "#a66cff",
        weight: 7,
        opacity: 0.98,
        lineCap: "round",
        lineJoin: "round",
        className: lineColor === "#2563eb"
            ? "animated-route-line route-cyan"
            : "animated-route-line route-purple"
    }).addTo(map);

    routeLayers.push(metroLine);

    validStops.forEach((stop, index) => {

        const isEndpoint =
            index === 0 || index === validStops.length - 1;

        const marker = L.circleMarker(
            [
                Number(stop.latitude),
                Number(stop.longitude)
            ],
            {
                radius: isEndpoint ? 8 : 5,
                color: lineColor,
                fillColor: "#ffffff",
                fillOpacity: 1,
                weight: 3
            }
        ).addTo(map);

        marker.bindTooltip(stop.stop_name);

        marker.bindPopup(
            `<strong>${stop.stop_name}</strong><br>` +
            (isEndpoint ? "Journey station" : "Metro station")
        );

        markers.push(marker);

    });

    return metroLine;

}


// Draw one Bus journey leg on the map.
async function drawBusLeg(busLeg, lineColor) {

    const response = await fetch(
        `${API_BASE}/api/transit/trip-stops`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                transport: "bus",
                trip_id: busLeg.trip_id
            })
        }
    );

    const data = await response.json();

    if (!response.ok || !data.trip || !data.trip.stops) {
        throw new Error(
            data.error || "Unable to load Bus stop sequence."
        );
    }

    const allStops = data.trip.stops;

    const originIndex = allStops.findIndex(
        stop => stop.stop_id === busLeg.origin_stop_id
    );

    const destinationIndex = allStops.findIndex(
        stop => stop.stop_id === busLeg.destination_stop_id
    );

    if (
        originIndex === -1 ||
        destinationIndex === -1 ||
        originIndex >= destinationIndex
    ) {
        throw new Error("Bus stop sequence could not be matched.");
    }

    const journeyStops = allStops.slice(
        originIndex,
        destinationIndex + 1
    );

    const validStops = journeyStops.filter(stop =>
        Number.isFinite(Number(stop.latitude)) &&
        Number.isFinite(Number(stop.longitude))
    );

    if (validStops.length < 2) {
        throw new Error("Bus stop coordinates are unavailable.");
    }

    const coordinates = validStops.map(stop => [
        Number(stop.latitude),
        Number(stop.longitude)
    ]);

    registerNavigationLeg(
        "bus",
        validStops,
        busLeg.bus_number || busLeg.route_name || busLeg.route_id || "Bus"
    );

    const busLine = L.polyline(coordinates, {
        color: lineColor === "#2563eb" ? "#35d9ff" : "#a66cff",
        weight: 7,
        opacity: 0.98,
        lineCap: "round",
        lineJoin: "round",
        className: lineColor === "#2563eb"
            ? "animated-route-line route-cyan"
            : "animated-route-line route-purple"
    }).addTo(map);

    routeLayers.push(busLine);

    validStops.forEach((stop, index) => {

        const isEndpoint =
            index === 0 || index === validStops.length - 1;

        const marker = L.circleMarker(
            [
                Number(stop.latitude),
                Number(stop.longitude)
            ],
            {
                radius: isEndpoint ? 8 : 5,
                color: lineColor,
                fillColor: "#ffffff",
                fillOpacity: 1,
                weight: 3
            }
        ).addTo(map);

        marker.bindTooltip(stop.stop_name);

        markers.push(marker);

    });

    return busLine;
}


// ==========================================
// 12. DRAW DIRECT BUS ROUTE
// ==========================================

async function drawBusRoute(busJourney) {

    const line = await drawBusLeg(
        busJourney,
        "#0d9488"
    );

    map.fitBounds(line.getBounds(), {
        padding: [40, 40]
    });

}


// ==========================================
// 13. DRAW BUS TRANSFER ROUTE
// ==========================================

async function drawBusTransferRoute(journey) {

    if (!journey.legs || journey.legs.length !== 2) {
        throw new Error("The two Bus journey legs were not received.");
    }

    const firstLeg = journey.legs[0];
    const secondLeg = journey.legs[1];

    const firstLine = await drawBusLeg(
        firstLeg,
        "#0d9488"
    );

    const secondLine = await drawBusLeg(
        secondLeg,
        "#2563eb"
    );

    const combinedBounds = L.featureGroup([
        firstLine,
        secondLine
    ]);

    map.fitBounds(combinedBounds.getBounds(), {
        padding: [40, 40]
    });

}


// ==========================================
// 14. DRAW DIRECT METRO ROUTE
// ==========================================

async function drawMetroRoute(metroJourney) {

    const line = await drawMetroLeg(metroJourney, "#e11d48");

    map.fitBounds(line.getBounds(), {
        padding: [40, 40]
    });

}


// ==========================================
// 15. DRAW METRO TRANSFER ROUTE
// ==========================================

async function drawMetroTransferRoute(journey) {

    if (!journey.legs || journey.legs.length !== 2) {
        throw new Error("The two Metro journey legs were not received.");
    }

    const firstLeg = journey.legs[0];
    const secondLeg = journey.legs[1];

    const firstLine = await drawMetroLeg(
        firstLeg,
        "#e11d48"
    );

    const secondLine = await drawMetroLeg(
        secondLeg,
        "#2563eb"
    );

    const combinedBounds = L.featureGroup([
        firstLine,
        secondLine
    ]);

    map.fitBounds(combinedBounds.getBounds(), {
        padding: [40, 40]
    });

}
// ==========================================
// 12. DIRECT METRO JOURNEY CARD
// ==========================================

function createMetroJourneyCard(metroJourney, index) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");
    title.textContent = metroJourney.route_name || "Metro Journey";

    const line = document.createElement("p");
    line.textContent = "Line: " + (metroJourney.route_id || "Metro");

    const times = document.createElement("div");
    times.className = "route-details";

    const departureBox = document.createElement("div");

    const departureValue = document.createElement("h2");
    departureValue.textContent = metroJourney.departure_time || "--:--";

    const departureLabel = document.createElement("p");
    departureLabel.textContent = "Departure";

    departureBox.append(departureValue, departureLabel);

    const arrivalBox = document.createElement("div");

    const arrivalValue = document.createElement("h2");
    arrivalValue.textContent = metroJourney.arrival_time || "--:--";

    const arrivalLabel = document.createElement("p");
    arrivalLabel.textContent = "Arrival";

    arrivalBox.append(arrivalValue, arrivalLabel);

    times.append(departureBox, arrivalBox);

    const duration = document.createElement("p");
    duration.textContent =
        "Estimated journey: " +
        formatDuration(metroJourney.duration_minutes);

    const stops = document.createElement("p");
    stops.textContent =
        "Stops: " + (metroJourney.stops_count ?? "Not available");

    const platform = document.createElement("p");
    platform.textContent =
        "Platform: " + (metroJourney.origin_platform_id || "Not specified");

    const headsign = document.createElement("p");
    headsign.textContent =
        "Train destination: " + (metroJourney.trip_headsign || "Not specified");

    const selectionText = document.createElement("p");
    selectionText.className = "selection-text";
    selectionText.textContent = "Click to show this journey on the map";

    card.append(
        title,
        line,
        times,
        duration,
        stops,
        platform,
        headsign,
        selectionText
    );

    return card;
}


// ==========================================
// 13. ONE-TRANSFER METRO JOURNEY CARD
// ==========================================

function createMetroTransferCard(journey) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");
    title.textContent = "Metro Journey – 1 Interchange";

    const interchange = document.createElement("p");
    interchange.textContent =
        "Change train at: " +
        (journey.interchange || "Interchange station");

    const routeDetails = document.createElement("div");
    routeDetails.className = "route-details";

    const departureBox = document.createElement("div");

    const departureValue = document.createElement("h2");
    departureValue.textContent = journey.departure_time || "--:--";

    const departureLabel = document.createElement("p");
    departureLabel.textContent = "Departure";

    departureBox.append(departureValue, departureLabel);

    const arrivalBox = document.createElement("div");

    const arrivalValue = document.createElement("h2");
    arrivalValue.textContent = journey.arrival_time || "--:--";

    const arrivalLabel = document.createElement("p");
    arrivalLabel.textContent = "Arrival";

    arrivalBox.append(arrivalValue, arrivalLabel);

    routeDetails.append(departureBox, arrivalBox);

    const duration = document.createElement("p");
    duration.textContent =
        "Total journey: " +
        formatDuration(journey.duration_minutes);

    const wait = document.createElement("p");
    wait.textContent =
        "Estimated transfer waiting time: " +
        formatDuration(journey.transfer_wait_minutes || 0);

    const legHeading = document.createElement("h4");
    legHeading.textContent = "Journey details";

    const legsList = document.createElement("div");

    (journey.legs || []).forEach((leg, index) => {

        const legInfo = document.createElement("p");

        legInfo.textContent =
            `Leg ${index + 1}: ${leg.route_name || "Metro"} | ` +
            `${leg.departure_time} → ${leg.arrival_time}`;

        legsList.appendChild(legInfo);

    });

    const selectionText = document.createElement("p");
    selectionText.className = "selection-text";
    selectionText.textContent =
        "Click to show both Metro lines on the map";

    card.append(
        title,
        interchange,
        routeDetails,
        duration,
        wait,
        legHeading,
        legsList,
        selectionText
    );

    return card;
}


// ==========================================
// 14. BUS JOURNEY CARDS
// ==========================================

function createBusJourneyCard(journey) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");
    title.textContent =
        "Bus " + (journey.bus_number || journey.route_id);

    const route = document.createElement("p");
    route.textContent =
        journey.origin + " → " + journey.destination;

    const stops = document.createElement("p");
    stops.textContent = "Stops: " + journey.stops_count;

    const duration = document.createElement("p");
    if (journey.duration_minutes !== undefined && journey.duration_minutes !== null) {
        duration.textContent =
            "Estimated journey: " + formatDuration(journey.duration_minutes);
    }

    const selection = document.createElement("p");
    selection.className = "selection-text";
    selection.textContent = "Click to show this bus route on the map";

    card.append(title, route, stops);

    if (duration.textContent) {
        card.appendChild(duration);
    }

    card.appendChild(selection);

    return card;
}


// ==========================================
// 15. BUS TRANSFER CARD
// ==========================================

function createBusTransferCard(journey) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");
    title.textContent = "Bus Journey – 1 Interchange";

    const buses = document.createElement("p");
    buses.textContent =
        "Buses: " + (journey.bus_numbers || []).join(" → ");

    const route = document.createElement("p");
    route.textContent =
        journey.origin + " → " + journey.destination;

    const interchange = document.createElement("p");
    interchange.textContent =
        "Change bus at: " + (journey.interchange || "Interchange stop");

    const stops = document.createElement("p");
    stops.textContent =
        "Total stops: " + (journey.stops_count ?? "Not available");

    const duration = document.createElement("p");
    if (journey.duration_minutes !== undefined && journey.duration_minutes !== null) {
        duration.textContent =
            "Total journey: " + formatDuration(journey.duration_minutes);
    }

    const selection = document.createElement("p");
    selection.className = "selection-text";
    selection.textContent = "Click to show this journey on the map";

    card.append(
        title,
        buses,
        route,
        interchange,
        stops
    );

    if (duration.textContent) {
        card.appendChild(duration);
    }

    card.appendChild(selection);

    return card;
}


// ==========================================
// 16. SEARCH BUS JOURNEYS
// ==========================================

async function searchBus(start, destination) {

    searchButton.disabled = true;
    searchButton.classList.add("is-searching");
    searchButton.setAttribute("aria-busy", "true");
    searchButton.textContent = "Finding Bus Routes...";

    clearOldRoutes();
    hideMap();

    results.textContent = "Checking direct Bus routes...";

    try {

        const requestOptions = {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                origin: start,
                destination: destination
            })
        };

        // STEP 1: Search direct Bus routes first.

        const directResponse = await fetch(
            `${API_BASE}/api/transit/bus-journeys`,
            requestOptions
        );

        const directData = await directResponse.json();
        console.log("DIRECT RESPONSE:", directData);

        if (!directResponse.ok) {
            throw new Error(
                directData.error || "Direct Bus search failed."
            );
        }

        let journeys = directData.journeys || [];
        let isTransfer = false;
        let dataNote = "";

        // STEP 2: Search transfers only if direct routes are unavailable.

        if (journeys.length === 0) {

            results.textContent =
                "No direct Bus route found. Checking interchange routes...";

            const transferResponse = await fetch(
                `${API_BASE}/api/transit/bus-transfer-journeys`,
                requestOptions
            );

            const transferData = await transferResponse.json();
            console.log("TRANSFER RESPONSE:", transferData);

            if (!transferResponse.ok) {
                throw new Error(
                    transferData.error || "Bus transfer search failed."
                );
            }

            journeys = transferData.journeys || [];
            isTransfer = true;
            dataNote = transferData.data_note || "";
        }

        // STEP 3: Remove duplicate Bus routes.

        const uniqueJourneys = new Map();

        journeys.forEach(journey => {

            let key;

            if (isTransfer) {

                key = (journey.bus_numbers || [])
                    .map(bus => String(bus).trim().toUpperCase())
                    .join("|");

            } else {

                key = String(
                    journey.bus_number || journey.route_id || ""
                ).trim().toUpperCase();

            }

            if (key && !uniqueJourneys.has(key)) {
                uniqueJourneys.set(key, journey);
            }

        });

        const finalJourneys = Array.from(
            uniqueJourneys.values()
        );

        // STEP 4: Display results.

        results.replaceChildren();

        const heading = document.createElement("h2");

        heading.textContent = isTransfer
            ? "Bus Journeys with One Interchange"
            : "Direct Bus Routes";

        const journeyText = document.createElement("p");
        journeyText.className = "journey-text";
        journeyText.textContent = start + " → " + destination;

        results.append(heading, journeyText);

        // STEP 5: Handle empty results.

        if (finalJourneys.length === 0) {

            const emptyMessage = document.createElement("p");

            emptyMessage.textContent =
                "No direct or one-interchange Bus journeys were found.";

            results.appendChild(emptyMessage);
            hideMap();

            return;
        }

        const count = document.createElement("p");

        count.textContent = isTransfer
            ? finalJourneys.length + " possible interchange journeys found"
            : finalJourneys.length + " direct Bus routes found";

        results.appendChild(count);

        // STEP 6: Show transfer-data warning.

        if (isTransfer && dataNote) {

            const note = document.createElement("p");

            note.textContent = dataNote;
            note.style.fontSize = "13px";
            note.style.color = "#64748b";
            note.style.marginTop = "12px";

            results.appendChild(note);
        }

        // STEP 7: Create Bus journey cards.

        const busCards = [];

        finalJourneys.forEach((journey, index) => {

            const card = isTransfer
                ? createBusTransferCard(journey)
                : createBusJourneyCard(journey);

            results.appendChild(card);
            busCards.push(card);

            card.addEventListener("click", async function () {

                busCards.forEach((otherCard, cardIndex) => {

                    otherCard.classList.toggle(
                        "selected",
                        cardIndex === index
                    );

                    const selection =
                        otherCard.querySelector(".selection-text");

                    if (selection) {
                        selection.textContent =
                            cardIndex === index
                                ? "✓ Selected Bus journey"
                                : "Click to show this journey on the map";
                    }

                });

                clearOldRoutes();
                showMap();

                try {

                    if (isTransfer) {
                        await drawBusTransferRoute(journey);
                    } else {
                        await drawBusRoute(journey);
                    }

                } catch (mapError) {

                    console.error("Bus map error:", mapError);

                    const errorMessage =
                        document.createElement("p");

                    errorMessage.textContent =
                        "Journey found, but map drawing failed: " +
                        mapError.message;

                    errorMessage.style.color = "#be123c";

                    results.appendChild(errorMessage);
                }

            });

        });

        // STEP 8: Automatically select the first journey.

        if (busCards.length > 0) {
            busCards[0].click();
        }

    } catch (error) {

        hideMap();

        showMessage("Bus search error: " + error.message);

        console.error("Bus search error:", error);

    } finally {

        searchButton.disabled = false;
        searchButton.classList.remove("is-searching");
        searchButton.removeAttribute("aria-busy");
        searchButton.textContent = "Search Routes";

    }

}


// ==========================================
// 17. DRAW BUS + METRO COMBINED ROUTE
// ==========================================

async function drawBusMetroRoute(journey) {

    if (!journey.bus_leg || !journey.metro_leg) {
        throw new Error("Bus or Metro journey details are missing.");
    }

    const busLine = await drawBusLeg(
        journey.bus_leg,
        "#0d9488"
    );

    const metroLine = await drawMetroLeg(
        journey.metro_leg,
        "#e11d48"
    );

    const combinedBounds = L.featureGroup([
        busLine,
        metroLine
    ]);

    map.fitBounds(combinedBounds.getBounds(), {
        padding: [40, 40]
    });
}
// ==========================================
// 18. OPTIMIZED NEAREST METRO STATION RESOLVER
// ==========================================

async function resolveNearestMetroStation(placeName) {

    const cleanedName = placeName.trim();

    // Skip geocoding when the user enters a known Metro station.
    const normalizedName = normalizeMetroStationName(cleanedName);

    const knownStationKeys = new Set([
        "miyapur", "miyapurmetro",
        "jntuh", "jntu",
        "kphb", "kphbcolony",
        "kukatpally",
        "ameerpet", "ameerpetmetro",
        "srnagar", "erragadda",
        "bharatnagar", "bharatnagara",
        "moosapet", "musapet",
        "newmarket", "malakpet",
        "mgbusstation",
        "lbnagar", "lbnagara", "lbnagarstation",
        "hiteccity", "hitechcity", "hiteccitymetro"
    ]);

    const stationKey = cleanedName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

    if (knownStationKeys.has(stationKey)) {
        return normalizedName;
    }

    // Reuse GPS coordinates if the starting point came from GPS.
    let latitude;
    let longitude;

    if (
        currentUserLocation &&
        cleanedName === startInput.value.trim()
    ) {

        latitude = currentUserLocation.latitude;
        longitude = currentUserLocation.longitude;

    } else {

        // Geocode the entered address.
        const url = new URL("https://photon.komoot.io/api/");

        url.searchParams.set("q", cleanedName);
        url.searchParams.set("lat", "17.3850");
        url.searchParams.set("lon", "78.4867");
        url.searchParams.set("limit", "1");

        const geoController = new AbortController();

        const geoTimeout = setTimeout(() => {
            geoController.abort();
        }, 9000);

        let geoResponse;

        try {

            geoResponse = await fetch(url, {
                signal: geoController.signal
            });

        } catch (error) {

            if (error.name === "AbortError") {
                throw new Error(
                    "Location lookup timed out for " +
                    cleanedName +
                    ". Please select the location from suggestions."
                );
            }

            throw error;

        } finally {

            clearTimeout(geoTimeout);

        }

        if (!geoResponse.ok) {
            throw new Error("Unable to locate " + cleanedName);
        }

        const geoData = await geoResponse.json();

        const coordinates =
            geoData.features?.[0]?.geometry?.coordinates;

        if (!coordinates) {
            throw new Error("Location not found: " + cleanedName);
        }

        [longitude, latitude] = coordinates;

    }

    // Find the nearest Metro station using the backend.
    const nearbyController = new AbortController();

    const nearbyTimeout = setTimeout(() => {
        nearbyController.abort();
    }, 9000);

    let nearbyResponse;

    try {

        nearbyResponse = await fetch(
            `${API_BASE}/api/transit/nearby`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                signal: nearbyController.signal,

                body: JSON.stringify({
                    latitude,
                    longitude,
                    transport: "metro",
                    radius_km: 10,
                    limit: 1
                })
            }
        );

    } catch (error) {

        if (error.name === "AbortError") {
            throw new Error(
                "Nearest Metro search timed out. Please try again."
            );
        }

        throw error;

    } finally {

        clearTimeout(nearbyTimeout);

    }

    const nearbyData = await nearbyResponse.json();

    if (!nearbyResponse.ok) {
        throw new Error(
            nearbyData.error || "Nearby Metro search failed."
        );
    }

    const nearestStation = nearbyData.stops?.[0];

    if (!nearestStation) {
        throw new Error(
            "No Metro station found within 10 km of " + cleanedName
        );
    }

    return nearestStation.stop_name;

}


// ==========================================
// 19. METRO SEARCH
// DIRECT METRO → METRO INTERCHANGE → BUS + METRO
// ==========================================

async function searchMetro(start, destination) {

    searchButton.disabled = true;
    searchButton.classList.add("is-searching");
    searchButton.setAttribute("aria-busy", "true");
    searchButton.textContent = "Finding Metro Journeys...";

    clearOldRoutes();
    hideMap();

    results.textContent = "Checking Bus + Metro and Metro connections...";

    try {

        // Resolve the destination first. The origin may be far from Metro
        // (for example Patancheru), so that must NOT stop Bus + Metro fallback.
        const metroDestination = await resolveNearestMetroStation(destination);

        let metroOrigin = null;
        let originMetroResolutionError = null;

        try {
            metroOrigin = await resolveNearestMetroStation(start);
        } catch (error) {
            if (
                String(error.message || "").includes("No Metro station found within 10 km")
            ) {
                originMetroResolutionError = error;
                console.info(
                    "No Metro near origin; trying Bus + Metro fallback:",
                    error.message
                );
            } else {
                throw error;
            }
        }

        console.log("Resolved Metro origin:", metroOrigin || "No nearby Metro; Bus fallback required");
        console.log("Resolved Metro destination:", metroDestination);

        // Only skip the Bus leg when the user entered an actual Metro station.
        const normalizeName = value =>
            String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

        const knownMetroStationNames = new Set([
            "miyapur",
            "jntu",
            "jntucollege",
            "kphb",
            "kphbcolony",
            "kukatpally",
            "ameerpet",
            "srnagar",
            "erragadda",
            "bharatnagar",
            "moosapet",
            "musapet",
            "newmarket",
            "malakpet",
            "mgbusstation",
            "lbnagar",
            "hiteccity",
            "hitechcity"
        ]);

        const enteredOriginKey = normalizeName(start);
        const originIsMetroStation =
            Boolean(metroOrigin) && knownMetroStationNames.has(enteredOriginKey);

        // For localities such as BN Reddy, first look for a Bus to the
        // nearest Metro station, even if a Metro journey exists afterwards.
        if (!originIsMetroStation) {

            results.textContent =
                "Finding the best Bus connection to " +
                metroOrigin +
                "...";

            try {

                const busMetroResponse = await fetch(
                    `${API_BASE}/api/transit/bus-metro-recommendation`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            origin: start,
                            destination: metroDestination
                        })
                    }
                );

                const busMetroData = await busMetroResponse.json();
                console.log("BUS + METRO RESPONSE:", busMetroData);

                if (!busMetroResponse.ok) {
                    throw new Error(
                        busMetroData.error ||
                        "Bus + Metro recommendation request failed."
                    );
                }

                const journey = busMetroData.journey;

                if (
                    journey &&
                    journey.bus_leg &&
                    journey.metro_leg
                ) {

                    results.replaceChildren();

                    const heading = document.createElement("h2");
                    heading.textContent = "Bus + Metro Journey";

                    const message = document.createElement("p");
                    message.textContent =
                        "Take a bus from your starting area to the interchange, then continue by Metro.";

                    const bus = document.createElement("p");
                    bus.textContent =
                        "🚌 Bus " +
                        (
                            journey.bus_leg.bus_number ||
                            journey.bus_leg.route_name ||
                            journey.bus_leg.route_id ||
                            "Route"
                        ) +
                        ": " +
                        (
                            journey.bus_leg.origin_stop_name ||
                            start
                        ) +
                        " → " +
                        (
                            journey.bus_leg.destination_stop_name ||
                            journey.interchange_station ||
                            metroOrigin
                        );

                    const interchange = document.createElement("p");
                    interchange.textContent =
                        "Interchange: " +
                        (
                            journey.interchange_station ||
                            journey.bus_leg.destination_stop_name ||
                            metroOrigin
                        );

                    const metro = document.createElement("p");
                    metro.textContent =
                        "🚇 Metro: " +
                        (
                            journey.metro_leg.origin_station_name ||
                            journey.interchange_station ||
                            journey.metro_leg.origin_platform_id ||
                            metroOrigin
                        ) +
                        " → " +
                        (
                            journey.metro_leg.destination_station_name ||
                            metroDestination
                        );

                    const card = document.createElement("div");
                    card.className = "route-card";
                    card.append(bus, interchange, metro);

                    results.append(heading, message, card);

                    card.addEventListener("click", async () => {

                        clearOldRoutes();
                        showMap();

                        try {
                            await drawBusMetroRoute(journey);
                        } catch (mapError) {
                            console.error(
                                "Bus + Metro map error:",
                                mapError
                            );
                            showMessage(
                                "Bus + Metro journey was found, but the map could not draw both legs: " +
                                mapError.message
                            );
                        }

                    });

                    card.click();
                    return;
                }

                console.warn(
                    "No Bus + Metro journey was returned. Trying Metro-only options next."
                );

            } catch (busMetroError) {

                // A missing Bus alternative should not prevent the user
                // from seeing any available Metro journey.
                console.warn(
                    "Bus + Metro lookup failed:",
                    busMetroError
                );

            }
        }

        // If the origin has no nearby Metro station and the Bus + Metro
        // fallback did not find a connection, do not call Metro APIs with null.
        if (!metroOrigin) {
            showMessage(
                "No Metro station is within 10 km of the starting location, and no Bus + Metro connection was found in the available timetable."
            );
            hideMap();
            return;
        }

        // Display Metro journeys and draw the selected route.
        function displayMetroJourneys(journeys, isTransfer, dataNote) {

            results.replaceChildren();

            const heading = document.createElement("h2");
            heading.textContent = isTransfer
                ? "Metro Journey with Interchange"
                : "Direct Metro Journey";

            const journeyText = document.createElement("p");
            journeyText.textContent =
                metroOrigin + " → " + metroDestination;

            results.append(heading, journeyText);

            const cards = [];

            journeys.forEach((journey, index) => {

                const card = isTransfer
                    ? createMetroTransferCard(journey)
                    : createMetroJourneyCard(journey, index);

                results.appendChild(card);
                cards.push(card);

                card.addEventListener("click", async function () {

                    cards.forEach((otherCard, cardIndex) => {
                        otherCard.classList.toggle(
                            "selected",
                            cardIndex === index
                        );
                    });

                    clearOldRoutes();
                    showMap();

                    try {
                        if (isTransfer) {
                            await drawMetroTransferRoute(journey);
                        } else {
                            await drawMetroRoute(journey);
                        }
                    } catch (mapError) {

                        console.error("Metro map error:", mapError);

                        const errorNote = document.createElement("p");
                        errorNote.textContent =
                            "Metro route found, but map drawing failed: " +
                            mapError.message;

                        results.appendChild(errorNote);
                    }

                });

            });

            if (dataNote) {
                const note = document.createElement("p");
                note.textContent = dataNote;
                note.style.fontSize = "13px";
                note.style.color = "#64748b";
                results.appendChild(note);
            }

            if (cards.length > 0) {
                cards[0].click();
            }
        }

        // STEP 1: Search direct Metro.
        const directResponse = await fetch(
            `${API_BASE}/api/transit/metro-journeys`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    origin: metroOrigin,
                    destination: metroDestination
                })
            }
        );

        const directData = await directResponse.json();
        console.log("DIRECT RESPONSE:", directData);

        if (!directResponse.ok) {
            throw new Error(
                directData.error || "Metro search failed."
            );
        }

        const directJourneys = directData.journeys || [];

        if (directJourneys.length > 0) {
            displayMetroJourneys(
                directJourneys,
                false,
                directData.data_note || ""
            );
            return;
        }

        // STEP 2: Search Metro interchange.
        results.textContent =
            "No direct Metro route. Checking Metro interchange routes...";

        const transferResponse = await fetch(
            `${API_BASE}/api/transit/metro-transfer-journeys`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    origin: metroOrigin,
                    destination: metroDestination
                })
            }
        );

        const transferData = await transferResponse.json();
            console.log("TRANSFER RESPONSE:", transferData);

        if (!transferResponse.ok) {
            throw new Error(
                transferData.error ||
                "Metro interchange search failed."
            );
        }

        const transferJourneys = transferData.journeys || [];

        if (transferJourneys.length > 0) {
            displayMetroJourneys(
                transferJourneys,
                true,
                transferData.data_note || ""
            );
            return;
        }

        showMessage(
            "No Bus + Metro connection or Metro journey was found for these locations."
        );
        hideMap();

    } catch (error) {

        hideMap();

        showMessage(
            "Metro search error: " + error.message
        );

        console.error(
            "Metro journey search error:",
            error
        );

    } finally {

        searchButton.disabled = false;
        searchButton.classList.remove("is-searching");
        searchButton.removeAttribute("aria-busy");
        searchButton.textContent = "Search Routes";

    }

}


// ==========================================
// 20. SEARCH ROAD ROUTES
// ==========================================

async function searchRoadRoutes(start, destination) {

    searchButton.disabled = true;
    searchButton.classList.add("is-searching");
    searchButton.setAttribute("aria-busy", "true");
    searchButton.textContent = "Finding Routes...";

    clearOldRoutes();
    hideMap();

    results.textContent = "Calculating your routes...";

    try {

        const response = await fetch(
            `${API_BASE}/api/directions`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    start: start,
                    destination: destination,
                    mode: selectedMode
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Route search failed");
        }

        if (!data.routes || data.routes.length === 0) {

            showMessage("No routes found.");
            return;

        }

        showMap();

        navigationDestination = {
            latitude: Number(data.destination.latitude),
            longitude: Number(data.destination.longitude),
            name: destination
        };
        if (startNavigationButton) startNavigationButton.disabled = false;
        if (navigationStatus) navigationStatus.textContent = "Road route ready. Press Start Navigation to follow your live GPS position.";

        results.replaceChildren();

        // Find fastest route.
        const fastestIndex = data.routes.reduce(
            (best, route, index, routes) =>
                route.duration_minutes < routes[best].duration_minutes
                    ? index : best,
            0
        );

        // Find shortest route.
        const shortestIndex = data.routes.reduce(
            (best, route, index, routes) =>
                route.distance_km < routes[best].distance_km
                    ? index : best,
            0
        );

        const heading = document.createElement("h2");
        heading.textContent = "Your Journey";

        const journey = document.createElement("p");
        journey.className = "journey-text";
        journey.textContent = start + " → " + destination;

        const modeHeading = document.createElement("p");

        modeHeading.textContent =
            "Travel Mode: " + modeNames[selectedMode];

        modeHeading.style.marginBottom = "15px";
        modeHeading.style.color = "#0d9488";
        modeHeading.style.fontWeight = "bold";

        const routeHeading = document.createElement("h3");

        routeHeading.textContent = "Compare Routes";
        routeHeading.className = "route-heading";

        results.append(
            heading,
            journey,
            modeHeading,
            routeHeading
        );

        const routeCards = [];
        const routeGeoLayers = [];

        data.routes.forEach((route, index) => {

            const card = document.createElement("div");
            card.className = "route-card";

            const titleRow = document.createElement("div");
            titleRow.className = "route-title-row";

            const title = document.createElement("h3");
            title.textContent = "Route " + route.route_number;

            const badges = document.createElement("div");
            badges.className = "route-badges";

            if (index === fastestIndex) {

                const badge = document.createElement("span");

                badge.className = "route-badge fastest";
                badge.textContent = "Fastest";

                badges.appendChild(badge);

            }

            if (index === shortestIndex) {

                const badge = document.createElement("span");

                badge.className = "route-badge shortest";
                badge.textContent = "Shortest";

                badges.appendChild(badge);

            }

            titleRow.append(title, badges);

            const details = document.createElement("div");
            details.className = "route-details";

            const distanceBox = document.createElement("div");

            const distanceValue = document.createElement("h2");
            distanceValue.textContent = route.distance_km + " km";

            const distanceLabel = document.createElement("p");
            distanceLabel.textContent = "Distance";

            distanceBox.append(distanceValue, distanceLabel);

            const durationBox = document.createElement("div");

            const durationValue = document.createElement("h2");
            durationValue.textContent =
                formatDuration(route.duration_minutes);

            const durationLabel = document.createElement("p");
            durationLabel.textContent = "Estimated time";

            durationBox.append(durationValue, durationLabel);

            details.append(distanceBox, durationBox);

            const selectionText = document.createElement("p");

            selectionText.className = "selection-text";
            selectionText.textContent = "Click to select this route";

            card.append(titleRow, details, selectionText);

            results.appendChild(card);

            routeCards.push(card);

            const routeLayer = L.geoJSON(route.geometry, {

                style: {
                    color: "#94a3b8",
                    weight: 5,
                    opacity: 0.6
                }

            }).addTo(map);

            routeLayers.push(routeLayer);
            routeGeoLayers.push(routeLayer);

            card.addEventListener("click", function () {

                routeCards.forEach((otherCard, cardIndex) => {

                    otherCard.classList.toggle(
                        "selected",
                        cardIndex === index
                    );

                    otherCard.querySelector(".selection-text").textContent =
                        cardIndex === index
                            ? "✓ Selected Route"
                            : "Click to select this route";

                });

                routeGeoLayers.forEach((layer, layerIndex) => {

                    layer.setStyle({

                        color: layerIndex === index
                            ? "#0d9488"
                            : "#94a3b8",

                        weight: layerIndex === index ? 7 : 4,

                        opacity: layerIndex === index ? 1 : 0.45

                    });

                });

                map.fitBounds(routeLayer.getBounds(), {
                    padding: [40, 40]
                });

                // Keep the exact selected road route so the Offline Pass can restore it.
                selectedRouteGeometry = route.geometry;
                selectedRouteEndpoints = {
                    start: { latitude: Number(data.start.latitude), longitude: Number(data.start.longitude), name: start },
                    destination: { latitude: Number(data.destination.latitude), longitude: Number(data.destination.longitude), name: destination }
                };
                selectedJourneySnapshot = {
                    origin: start,
                    destination,
                    mode: selectedMode,
                    summary: `${route.distance_km} km · ${formatDuration(route.duration_minutes)}`
                };
                const saveButton = document.getElementById("saveOfflinePass");
                if (saveButton) saveButton.disabled = false;

            });

        });

        // Add starting point marker.
        const startMarker = L.marker([
            data.start.latitude,
            data.start.longitude
        ]).bindPopup("Starting Point: " + start);

        // Add destination marker.
        const destinationMarker = L.marker([
            data.destination.latitude,
            data.destination.longitude
        ]).bindPopup("Destination: " + destination);

        startMarker.addTo(map);
        destinationMarker.addTo(map);

        markers.push(startMarker, destinationMarker);

        // Automatically select first route.
        if (routeCards.length > 0) {
            routeCards[0].click();
        }

        if (data.time_note) {

            const note = document.createElement("p");

            note.textContent = data.time_note;
            note.style.fontSize = "13px";
            note.style.color = "#64748b";
            note.style.marginTop = "12px";

            results.appendChild(note);

        }

    } catch (error) {

        hideMap();

        showMessage("Route search error: " + error.message);

        console.error("Route search error:", error);

    } finally {

        searchButton.disabled = false;
        searchButton.classList.remove("is-searching");
        searchButton.removeAttribute("aria-busy");
        searchButton.textContent = "Search Routes";

    }

}


// ==========================================
// 21. MAIN SEARCH BUTTON
// ==========================================

searchButton.addEventListener("click", async function () {

    startSuggestions.replaceChildren();
    destinationSuggestions.replaceChildren();

    const start = startInput.value.trim();
    const destination = destinationInput.value.trim();

    if (!start || !destination) {

        alert("Please enter both locations.");
        return;

    }

    if (start.toLowerCase() === destination.toLowerCase()) {

        alert("Starting location and destination cannot be the same.");
        return;

    }

    hideMap();
    clearOldRoutes();

    // Metro search.
    if (selectedMode === "metro") {

        await searchMetro(start, destination);

        return;

    }

    // Bus search.
    if (selectedMode === "bus") {

        await searchBus(start, destination);

        return;

    }

    // Other transport modes.
    if (!roadModes.includes(selectedMode)) {

        const messages = {

            bus_metro:
                "Combined Bus + Metro journey planning is not connected yet. We need to build the transfer and connection logic.",

            all:
                "All Transport journey comparison is not connected yet. We need to combine the available road and public transport journeys."

        };

        showMessage(
            messages[selectedMode] ||
            "This transport mode is not available yet."
        );

        return;

    }

    await searchRoadRoutes(start, destination);

});


// ==========================================


// ==========================================
// HACKATHON FEATURES: ASSISTANT, COMMUNITY, OFFLINE PASS
// ==========================================

let selectedJourneySnapshot = null;
let selectedRouteGeometry = null;
let selectedRouteEndpoints = null;

function ensureInnovationFeatures() {
    if (document.getElementById("innovationFeatures")) return;

    const section = document.createElement("section");
    section.id = "innovationFeatures";
    section.className = "innovation-features";
    section.innerHTML = `
      <div class="innovation-heading">
        <span class="section-kicker">SMART MOBILITY TOOLS</span>
        <h2>Travel smarter<span class="heading-dot">.</span></h2>
        <p>Helpful tools connected to your Hyderabad journey.</p>
      </div>
      <div class="innovation-grid innovation-grid-two">
        <article class="innovation-card">
          <h3>✦ Smart Journey Assistant</h3>
          <p class="feature-hint">Ask for a route, the fastest available option, or details about your current journey.</p>
          <div id="assistantMessages" class="assistant-messages" aria-live="polite">
            <p class="assistant-reply">Hi! Tell me where you want to travel. Example: “Find the fastest route from Kukatpally to Ameerpet by Metro”.</p>
          </div>
          <form id="assistantForm" class="feature-form">
            <input id="assistantInput" type="text" placeholder="Ask about your journey..." maxlength="300" autocomplete="off">
            <button type="submit">Ask</button>
          </form>
          <small class="feature-hint">This prototype understands common travel requests and uses your planner's route and timetable data. It does not provide live traffic predictions.</small>
        </article>
        <article class="innovation-card">
          <h3>⬇ Offline Journey Pass</h3>
          <p class="feature-hint">Save a searched journey on this device and view its details later, even without internet.</p>
          <div class="feature-button-row">
            <button id="saveOfflinePass" type="button" class="feature-action" disabled>Save journey pass</button>
            <button id="viewOfflinePass" type="button" class="feature-action secondary">View saved pass</button>
          </div>
          <div id="offlinePassDetails" class="offline-pass-details" aria-live="polite"></div>
          <p id="offlinePassStatus" class="feature-hint">Search for a route first. Your saved pass stays in this browser on this device.</p>
        </article>
      </div>
    `;
    const footer = document.querySelector(".page-footer");
    (footer || document.querySelector("main")).before(section);

    const assistantForm = document.getElementById("assistantForm");
    assistantForm.addEventListener("submit", handleAssistantQuestion);
    document.getElementById("saveOfflinePass").addEventListener("click", saveOfflineJourney);
    document.getElementById("viewOfflinePass").addEventListener("click", viewOfflineJourney);
}

function assistantSay(message, who = "assistant") {
    const box = document.getElementById("assistantMessages");
    if (!box) return;
    const p = document.createElement("p");
    p.className = who === "user" ? "assistant-user" : "assistant-reply";
    p.textContent = message;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
}

function handleAssistantQuestion(event) {
    event.preventDefault();
    const input = document.getElementById("assistantInput");
    const question = input.value.trim();
    if (!question) return;
    assistantSay(question, "user");
    input.value = "";

    const routeMatch = question.match(/(?:route|go|travel|reach|directions?|journey)\s+(?:me\s+)?from\s+(.+?)\s+to\s+(.+?)(?:[?.!]|$)/i)
        || question.match(/^(.+?)\s+to\s+(.+?)(?:[?.!]|$)/i);
    const fastestIntent = /fastest|quickest|least\s*time|too\s*fast|fast\s*route/i.test(question);
    const asksCurrent = /my\s+(route|journey)|current\s+(route|journey)|how\s+long|travel\s+time|interchange|where\s+(should|do)\s+i/i.test(question);

    if (routeMatch) {
        startInput.value = routeMatch[1].trim();
        destinationInput.value = routeMatch[2].trim();
    }

    // Respect an explicitly requested mode; otherwise retain the mode selected in the planner.
    const requestedMode = question.match(/\b(bus|metro|car|motorcycle|bicycle|cycling|walking)\b/i)?.[1]?.toLowerCase();
    const modeMap = { bicycle: "cycling" };
    if (requestedMode) {
        const mode = modeMap[requestedMode] || requestedMode;
        const modeButton = document.querySelector(`.mode-btn[data-mode="${mode}"]`);
        if (modeButton) modeButton.click();
    }

    if (routeMatch || fastestIntent) {
        if (!startInput.value.trim() || !destinationInput.value.trim()) {
            assistantSay("Please enter both your starting point and destination in the planner, or ask like this: ‘Find the fastest route from Kukatpally to Ameerpet’. ");
            document.getElementById("planner")?.scrollIntoView({ behavior: "smooth" });
            return;
        }
        const preference = fastestIntent ? "fastest available" : "requested";
        assistantSay(`Searching the ${preference} ${modeNames[selectedMode]} route from ${startInput.value.trim()} to ${destinationInput.value.trim()}. I'll use the planner's available route data.`);
        document.getElementById("planner")?.scrollIntoView({ behavior: "smooth" });
        searchButton.click();
        return;
    }

    if (selectedJourneySnapshot) {
        const snapshot = selectedJourneySnapshot;
        if (/fastest|quickest|time/i.test(question)) {
            assistantSay(`Your last searched journey is ${snapshot.origin} to ${snapshot.destination} by ${modeNames[snapshot.mode] || snapshot.mode}. ${snapshot.summary || "The planner has route details available."} To compare a fresh fastest option, ask me to find the fastest route or press Search Routes.`);
        } else if (asksCurrent) {
            assistantSay(`Your last searched journey is ${snapshot.origin} to ${snapshot.destination}. ${snapshot.summary || "The route details are available in Route Results."}`);
        } else {
            assistantSay("I can help with route searches and journey details. Try ‘Find the fastest route from Kukatpally to Ameerpet by Metro’, or ask about your currently searched journey.");
        }
    } else {
        assistantSay("I can understand route requests such as ‘Find the fastest route from Kukatpally to Ameerpet by Metro’. Enter both places in your message and I'll start the planner search.");
    }
}

function saveOfflineJourney() {
    const status = document.getElementById("offlinePassStatus");
    const details = document.getElementById("offlinePassDetails");
    const snapshot = selectedJourneySnapshot;
    if (!snapshot || !snapshot.origin || !snapshot.destination) {
        status.textContent = "Search and load a route before saving your journey pass.";
        return;
    }

    const pass = {
        version: 1,
        savedAt: new Date().toISOString(),
        origin: snapshot.origin,
        destination: snapshot.destination,
        mode: snapshot.mode || selectedMode,
        summary: snapshot.summary || "Saved route from Smart Route Planner",
        routeGeometry: selectedRouteGeometry || null,
        endpoints: selectedRouteEndpoints || null,
        legs: navigationLegs.map(leg => ({
            mode: leg.mode,
            serviceName: leg.serviceName,
            stops: (leg.stops || []).map(stop => ({
                name: stop.stop_name || stop.name || "Stop",
                latitude: Number(stop.latitude),
                longitude: Number(stop.longitude)
            }))
        }))
    };

    try {
        localStorage.setItem("smartRoutePlannerOfflinePass", JSON.stringify(pass));
        status.textContent = "✓ Journey pass saved on this device.";
        if (details) details.textContent = `${pass.origin} → ${pass.destination} · ${modeNames[pass.mode] || pass.mode} · Saved ${new Date(pass.savedAt).toLocaleString()}`;
    } catch (error) {
        status.textContent = "Could not save. Your browser may be blocking local storage or in private mode.";
    }
}

function viewOfflineJourney() {
    const status = document.getElementById("offlinePassStatus");
    const details = document.getElementById("offlinePassDetails");
    try {
        const raw = localStorage.getItem("smartRoutePlannerOfflinePass");
        if (!raw) {
            status.textContent = "No saved journey pass found on this device. Search a route and choose Save journey pass.";
            if (details) details.textContent = "";
            return;
        }
        const pass = JSON.parse(raw);
        const legText = (pass.legs || []).map((leg, i) =>
            `${i + 1}. ${String(leg.mode || "").toUpperCase()} ${leg.serviceName || ""}: ${(leg.stops || []).map(stop => stop.name).join(" → ")}`
        ).filter(Boolean).join(" | ");
        if (details) details.textContent = `${pass.origin} → ${pass.destination} · ${modeNames[pass.mode] || pass.mode} · ${legText || pass.summary || "Route details saved"}`;

        // Restore the saved journey onto the Leaflet map without calling the routing API.
        clearOldRoutes();
        showMap();
        selectedMode = pass.mode || "car";
        selectedJourneySnapshot = { origin: pass.origin, destination: pass.destination, mode: pass.mode, summary: pass.summary };
        selectedRouteGeometry = pass.routeGeometry || null;
        selectedRouteEndpoints = pass.endpoints || null;
        navigationLegs = (pass.legs || []).map(leg => ({
            mode: leg.mode,
            serviceName: leg.serviceName,
            stops: (leg.stops || []).map(stop => ({ stop_name: stop.name, latitude: Number(stop.latitude), longitude: Number(stop.longitude) }))
        }));

        const restoredLayers = [];
        if (pass.routeGeometry && typeof pass.routeGeometry === "object") {
            const layer = L.geoJSON(pass.routeGeometry, { style: { color: "#35d9ff", weight: 7, opacity: 0.95 } }).addTo(map);
            routeLayers.push(layer);
            restoredLayers.push(layer);
        }
        (pass.legs || []).forEach((leg, index) => {
            const points = (leg.stops || []).filter(stop => Number.isFinite(Number(stop.latitude)) && Number.isFinite(Number(stop.longitude))).map(stop => [Number(stop.latitude), Number(stop.longitude)]);
            if (points.length >= 2) {
                const layer = L.polyline(points, { color: index % 2 ? "#a66cff" : "#35d9ff", weight: 7, opacity: 0.95 }).addTo(map);
                routeLayers.push(layer);
                restoredLayers.push(layer);
            }
        });
        const endpoints = pass.endpoints;
        if (endpoints?.start && Number.isFinite(Number(endpoints.start.latitude)) && Number.isFinite(Number(endpoints.start.longitude))) {
            const marker = L.marker([Number(endpoints.start.latitude), Number(endpoints.start.longitude)]).bindPopup("Start: " + pass.origin).addTo(map);
            markers.push(marker);
        }
        if (endpoints?.destination && Number.isFinite(Number(endpoints.destination.latitude)) && Number.isFinite(Number(endpoints.destination.longitude))) {
            const marker = L.marker([Number(endpoints.destination.latitude), Number(endpoints.destination.longitude)]).bindPopup("Destination: " + pass.destination).addTo(map);
            markers.push(marker);
            navigationDestination = { latitude: Number(endpoints.destination.latitude), longitude: Number(endpoints.destination.longitude), name: pass.destination };
        } else {
            const lastLeg = navigationLegs[navigationLegs.length - 1];
            const lastStop = lastLeg?.stops?.[lastLeg.stops.length - 1];
            if (lastStop) navigationDestination = { latitude: Number(lastStop.latitude), longitude: Number(lastStop.longitude), name: lastStop.stop_name };
        }
        if (restoredLayers.length) {
            const group = L.featureGroup(restoredLayers);
            map.fitBounds(group.getBounds(), { padding: [40, 40] });
        } else if (endpoints?.start) {
            map.setView([Number(endpoints.start.latitude), Number(endpoints.start.longitude)], 14);
        }
        if (startNavigationButton) startNavigationButton.disabled = !(navigationDestination || navigationLegs.length);
        if (navigationStatus) navigationStatus.textContent = "Saved journey restored. Press Start Navigation to use device GPS.";
        status.textContent = `✓ Saved route restored on the map. Saved ${new Date(pass.savedAt).toLocaleString()}. Route lines and instructions are stored locally; map background tiles still require prior caching or internet.`;
    } catch (error) {
        console.error("Offline pass restore failed:", error);
        status.textContent = "The saved journey pass could not be restored. Save a new pass after selecting a route.";
    }
}

document.addEventListener("DOMContentLoaded", ensureInnovationFeatures);
if (document.readyState !== "loading") ensureInnovationFeatures();

// Capture a journey only after the planner successfully reveals its route map.
const originalShowMapForPass = showMap;
showMap = function() {
    originalShowMapForPass();
    selectedJourneySnapshot = {
        origin: startInput.value.trim(),
        destination: destinationInput.value.trim(),
        mode: selectedMode,
        summary: navigationLegs.length
            ? `${navigationLegs.length} transit leg(s) loaded.`
            : `${modeNames[selectedMode] || selectedMode} route loaded.`
    };
    const saveButton = document.getElementById("saveOfflinePass");
    if (saveButton) saveButton.disabled = false;
};

// Keep the snapshot updated with stop-by-stop details as transit legs load.
const originalRegisterNavigationLeg = registerNavigationLeg;
registerNavigationLeg = function(mode, stops, serviceName) {
    originalRegisterNavigationLeg(mode, stops, serviceName);
    selectedJourneySnapshot = {
        origin: startInput.value.trim(),
        destination: destinationInput.value.trim(),
        mode: selectedMode,
        summary: `${navigationLegs.length} transit leg(s), including ${serviceName || mode}.`
    };
    const saveButton = document.getElementById("saveOfflinePass");
    if (saveButton) saveButton.disabled = false;
};

// END OF SMART ROUTE PLANNER
// ==========================================