
// Create the Hyderabad map
const map = L.map("map").setView(
    [17.3850, 78.4867],
    12
);

// Load real OpenStreetMap tiles
L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }
).addTo(map);

const startInput = document.getElementById("start");
const destinationInput = document.getElementById("destination");
const searchButton = document.getElementById("searchBtn");
const results = document.getElementById("results");

searchButton.addEventListener("click", async function () {

    const start = startInput.value.trim();
    const destination = destinationInput.value.trim();

    if (!start || !destination) {
        alert("Please enter both locations.");
        return;
    }

    results.textContent = "Connecting to Python backend...";

    try {

        // Send locations to Flask
        const response = await fetch(
            "http://127.0.0.1:5000/api/route",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    start: start,
                    destination: destination
                })
            }
        );

        // Receive response
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Request failed");
        }

        // Display backend response
        results.replaceChildren();

        const heading = document.createElement("h2");
        heading.textContent = "Backend Response";

        const details = document.createElement("p");
        details.textContent =
            "Starting Point: " + data.start +
            " | Destination: " + data.destination;

        const message = document.createElement("p");
        message.textContent = data.message;

        const status = document.createElement("p");
        status.textContent = data.status;

        results.append(heading, details, message, status);

    } catch (error) {

        results.textContent = "Error: " + error.message;

    }

});
    