# Living Room Tennis

An open-source **browser tennis game** that turns your phone into a racket. The opponent serves on your TV, the ball crosses the bottom of the screen and bounces on your floor, and a short swing sends it back. A projector draws the ball and its landing ring. One computer runs the match on your local network.

![Living Room Tennis in play: a serve on the blue Three.js court with the opponent at the far baseline](images/court.webp)

**[Quick start](#quick-start) · [Projector setup](#map-the-projector-to-the-floor) · [iPhone motion controls](#use-an-iphone-as-a-tennis-racket) · [Troubleshooting](#troubleshooting)**

## Quick start

You can play the first rally on a laptop before setting up a TV, projector or phone. You'll need **Node.js 22.18+**, npm, Git and **OpenSSL 3 or newer** on your `PATH`. Connect to a private home network first.

```sh
git clone https://github.com/egebese/living-room-tennis.git
cd living-room-tennis
npm ci
npm start
```

Open [the control panel](http://127.0.0.1:8080/admin) on the host. Press **P** to serve. Watch the floor preview and press **Space** when the ball reaches the bright ring. Hold **←** or **→** as you hit to aim down either side. First to seven wins.

For the full court on one computer, open [the TV view](http://127.0.0.1:8080/tv) in a second window alongside the control panel. Keep the terminal running. **Ctrl+C** stops the server.

## Set up the room

Use the addresses printed by `npm start` for other devices. Replace `HOST` below with the computer's LAN IP, not `localhost`.

| Screen | Address | What to do |
| --- | --- | --- |
| Host computer | `http://HOST:8080/admin` | Check connections, adjust the floor and start a match. |
| TV | `http://HOST:8080/tv` | Open the court in the TV browser. Press OK or Enter to start with sound. |
| Projector | `http://HOST:8080/floor` | Open on a computer connected by HDMI. Click or press Enter for full screen. |
| Phone | `http://HOST:8080/racket` | Choose touch controls to play immediately, or follow the motion setup below. |

One laptop can drive the projector and run the server. Use an extended desktop rather than mirroring the control panel. Ethernet and Wi-Fi work together as long as the devices can reach each other on the same subnet.

**Use a trusted LAN only.** Other people on that subnet can control the match. There are no accounts or passwords. Don't forward these ports to the internet.

### Map the projector to the floor

1. Aim the projector at a clear patch of floor in front of the TV. A side-mounted tripod works. Stay within the projector's supported tilt range and keep cables out of the swing area.
2. Press **G** in the control panel to show the calibration grid. Press **R** until the TV arrow points toward the TV. If the ball comes from the side, rotate by a quarter turn, not a half turn.
3. Drag the four numbered corners in the preview until the projected grid looks rectangular on the floor. Select a corner and use the arrow keys to fine-tune it.
4. Align the ball's horizontal exit with the TV. If one display shows the ball too early, increase the delay on that display. Press **G** to hide the grid, then **P** to play.

The server remembers the mapping in `Saved/court.json`. The floor is black except for the ball, cues and short match messages, so you don't need to cover the whole room with light.

### Use an iPhone as a tennis racket

Touch mode works without a certificate: swipe to set direction and power, or tap to aim. For motion controls, [Safari requires a secure context and a tap to request permission](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/requestPermission_static).

1. In the host's control panel, scan the certificate QR code with your iPhone and open it in Safari. The server generates its own local certificate.
2. **Before trusting it**, compare its SHA-256 fingerprint with the one in the host terminal. Don't install it if you can't verify the match. A trusted root affects the whole phone.
3. Open **Settings → Profile Downloaded → Install**. Then go to **Settings → General → About → Certificate Trust Settings** and [enable trust](https://support.apple.com/en-us/102390) for that certificate only.
4. Scan the controller QR code or open `https://HOST:8443/racket`. Enable motion, allow access, then make three short practice swings. Use a wrist strap and clear the space around you. No overhead swings are needed.

The phone estimates timing, power and aim from motion, not your exact position in the room. When you're done, remove the profile under **Settings → General → VPN & Device Management**. If the host's IP changes or the 90-day server certificate expires, verify the newly generated certificate before using motion again.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| TV reports `ERR_SSL_PROTOCOL_ERROR` | Type `http://` explicitly on port `8080`. HTTPS uses `8443`. If the TV forces HTTPS, use a computer connected by HDMI. |
| TV graphics stutter or WebGL is unavailable | Open `http://HOST:8080/tv?flat` for the 2D court. |
| Other screens can't connect | Check the host firewall and disable guest-network isolation. If a VPN or virtual network was selected, run `LAN_IP=192.168.1.20 npm start` with your own LAN address. |
| OpenSSL rejects `-noenc` on macOS | Check `openssl version`. With Homebrew, run `brew install openssl@3` and then `export PATH="$(brew --prefix openssl@3)/bin:$PATH"` before starting. |

## How it works

A Node.js server owns the score and ball trajectory. Each browser uses the same TypeScript simulation and a synchronized clock, so the TV and floor render one ball without streaming video. Three.js draws the stadium; a four-corner homography maps the floor animation onto the projector. The phone processes motion locally and sends swing events over WebSockets.

Run `npm test` for rally, motion and projection tests. `npm run build` compiles the shared simulation. `npm start` builds and serves the game, including local copies of its dependencies. No cloud service or API key is required.

## License and credits

[MIT](LICENSE). The [fal logo](https://lobehub.com/icons/fal) on the court uses the [Lobe Icons](https://github.com/lobehub/lobe-icons/tree/c71762f85b4eb965f369de91a1063cd5cebbd623/packages/static-svg/icons) vector paths, © 2023 LobeHub, under the MIT license. Brand names and marks belong to their respective owners.
