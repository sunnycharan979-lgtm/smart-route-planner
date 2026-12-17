
/* =========================================
   SMART ROUTE PLANNER
   HYDERABAD PARALLAX SCROLL ANIMATION
========================================= */

(() => {

    const scenes = [
        document.querySelector(".scene-hitech"),
        document.querySelector(".scene-bridge"),
        document.querySelector(".scene-charminar")
    ].filter(Boolean);

    if (!scenes.length) {
        console.warn("Parallax background scenes not found.");
        return;
    }

    let ticking = false;

    function updateBackground() {

        const scrollHeight =
            document.documentElement.scrollHeight;

        const maxScroll = Math.max(
            1,
            scrollHeight - window.innerHeight
        );

        const progress = Math.min(
            1,
            Math.max(0, window.scrollY / maxScroll)
        );

        const scenePositions = [
            0,
            0.5,
            1
        ];

        scenes.forEach((scene, index) => {

            const distance = Math.abs(
                progress - scenePositions[index]
            );

            const opacity = Math.max(
                0,
                1 - distance / 0.52
            );

            scene.style.opacity = opacity;

            const scale = 1.08 - progress * 0.04;

            const movement = progress * -3;

            scene.style.transform =
                `scale(${scale}) translate3d(0, ${movement}%, 0)`;

        });

        ticking = false;
    }

    function requestUpdate() {

        if (!ticking) {

            window.requestAnimationFrame(updateBackground);

            ticking = true;
        }
    }

    window.addEventListener(
        "scroll",
        requestUpdate,
        { passive: true }
    );

    window.addEventListener(
        "resize",
        requestUpdate
    );

    window.addEventListener(
        "load",
        updateBackground
    );

    updateBackground();

})();
