/**
 * Vercel function: tells the game which TURN relay to use when two players'
 * networks refuse a direct connection. Set RELAY_ADDRESS ("host:port"),
 * RELAY_USERNAME and RELAY_PASSWORD in the Vercel project. Browsers need the
 * login to use the relay, so it is public: use a password used nowhere else.
 */
export default function handler(_request, response) {
  const { RELAY_ADDRESS, RELAY_USERNAME, RELAY_PASSWORD } = process.env;
  const configured = RELAY_ADDRESS && RELAY_USERNAME && RELAY_PASSWORD;
  response.setHeader('Cache-Control', 'no-store');
  response.status(200).json({
    servers: !configured ? [] : [{
      urls: ['udp', 'tcp'].map((way) => `turn:${RELAY_ADDRESS.trim()}?transport=${way}`),
      username: RELAY_USERNAME.trim(),
      credential: RELAY_PASSWORD.trim(),
    }],
  });
}
