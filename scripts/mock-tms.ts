import { MockTms } from "../src/lib/mock-tms";
// Flaky on purpose, like the real sandbox: 10% errors and 10% lost write responses.
const mock = new MockTms({ errorRate: 0.1, lostResponseRate: 0.1, rateLimit: Number(process.env.MOCK_RATE_LIMIT ?? 30) });
console.log(`Simulated TMS on ${await mock.start(Number(process.env.PORT ?? 4010))}`);
