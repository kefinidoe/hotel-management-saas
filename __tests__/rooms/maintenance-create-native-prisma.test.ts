import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Native query engine, local handwritten fixture; no migrations or remote DB.
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "user-a" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "MANAGER" }), requireRole: () => null, requireModule: async () => null, ROLE_GROUPS: { MAINTENANCE: ["MANAGER"], HOUSEKEEPING: ["MANAGER"], MANAGEMENT: ["MANAGER"] } }));
vi.mock("@/lib/notifications", () => ({ notify: vi.fn() }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: state.hotelId, userId: state.userId, role: "MANAGER" }) }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `maintenance_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let snapshotGate: { read: () => void; release: Promise<void> } | null = null;
let gate: { acquired: () => void; attempted: () => void; release: Promise<void>; calls: number } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const value = Reflect.get(t, key, t);
      if (key === "maintenanceTicket") return new Proxy(value, { get(model, operation) {
        const method = Reflect.get(model, operation, model);
        if (operation === "findMany") return async (...args: unknown[]) => {
          const result = await method.apply(model, args);
          const current = snapshotGate;
          if (current) { current.read(); await current.release; }
          return result;
        };
        return typeof method === "function" ? method.bind(model) : method;
      } });
      if (key !== "$queryRaw") return typeof value === "function" ? value.bind(t) : value;
      return async (strings: TemplateStringsArray, ...args: unknown[]) => {
        const current = gate, isLock = strings.join("").includes("pg_advisory_xact_lock");
        const order = isLock && current ? ++current.calls : 0;
        if (order === 2 && current) current.attempted();
        const result = await (value as any).call(t, strings, ...args);
        if (order === 1 && current) { current.acquired(); await current.release; }
        return result;
      };
    } })), options as any);
  } }) as PrismaClient;
}
let post: typeof import("@/app/api/maintenance/route").POST;
let get: typeof import("@/app/api/maintenance/route").GET;
let page: typeof import("@/app/dashboard/maintenance/page").default;
let put: typeof import("@/app/api/maintenance/[id]/route").PUT;
let listTasks: typeof import("@/app/api/housekeeping/route").GET;
let housekeepingPage: typeof import("@/app/dashboard/housekeeping/page").default;
let updateTask: typeof import("@/app/api/housekeeping/[id]/route").PUT;
const req = (key: string, title = "Leaking tap", extra: Record<string, string> = {}) => new Request("http://localhost/api/maintenance", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key, ...extra }, body: JSON.stringify({ title, roomId: null, priority: "normal", takeOutOfService: false }) });
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture PostgreSQL directory");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "MaintenanceStatus" AS ENUM ('OPEN','IN_PROGRESS','WAITING_PARTS','COMPLETED')`,
    `CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE','RESERVED','OCCUPIED','DIRTY','CLEANING','READY','MAINTENANCE','OUT_OF_ORDER')`,
    `CREATE TYPE "HousekeepingStatus" AS ENUM ('NEEDS_CLEANING','IN_PROGRESS','READY_FOR_INSPECTION','READY')`,
    `CREATE TYPE "ReservationStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','CHECKED_OUT','CANCELLED','NO_SHOW')`,
    `CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE','SUSPENDED','INVITED')`,
    `CREATE TYPE "HotelRole" AS ENUM ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER','RECEPTIONIST','ACCOUNTANT','CASHIER','WAITER','HOUSEKEEPER','TECHNICIAN')`,
    `CREATE TABLE "User" (id text PRIMARY KEY, name text NOT NULL, "isActive" boolean NOT NULL)`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY, "hotelId" text NOT NULL, "userId" text NOT NULL, role "HotelRole" NOT NULL, status "MembershipStatus" NOT NULL, department text)`,
    `CREATE TABLE "RoomType" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL)`,
    `CREATE TABLE "Room" (id text PRIMARY KEY,"hotelId" text NOT NULL,number text NOT NULL,floor text,"roomTypeId" text NOT NULL,status "RoomStatus" NOT NULL,"isActive" boolean NOT NULL,notes text,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text NOT NULL,status "ReservationStatus" NOT NULL, UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "ReservationRoom" (id text PRIMARY KEY,"hotelId" text NOT NULL,"reservationId" text NOT NULL,"roomId" text NOT NULL)`,
    `CREATE TABLE "HousekeepingTask" (id text PRIMARY KEY,"hotelId" text NOT NULL,"roomId" text NOT NULL,status "HousekeepingStatus" NOT NULL,"assigneeId" text,priority text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "MaintenanceTicket" (id text PRIMARY KEY, "hotelId" text NOT NULL, "roomId" text, title text NOT NULL, description text, priority text NOT NULL, status "MaintenanceStatus" NOT NULL, "assigneeId" text, cost numeric(10,2), "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" integer NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE("hotelId",operation,"requestKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY, "hotelId" text, "userId" text, action text NOT NULL, entity text NOT NULL, "entityId" text, metadata jsonb, "ipAddress" text, "createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = instrument(db);
  const maintenance = await import("@/app/api/maintenance/route");
  post = maintenance.POST; get = maintenance.GET;
  page = (await import("@/app/dashboard/maintenance/page")).default;
  put = (await import("@/app/api/maintenance/[id]/route")).PUT;
  updateTask = (await import("@/app/api/housekeeping/[id]/route")).PUT;
  listTasks = (await import("@/app/api/housekeeping/route")).GET;
  housekeepingPage = (await import("@/app/dashboard/housekeeping/page")).default;
}, 30000);
beforeEach(async () => { if (!enabled) return; state.hotelId = "hotel-a"; state.userId = "user-a"; gate = null; snapshotGate = null; await db.$executeRawUnsafe('TRUNCATE "InventoryRequest", "AuditLog", "MaintenanceTicket", "RoomType", "Room", "Reservation", "ReservationRoom", "HousekeepingTask", "HotelMembership", "User"'); });
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("maintenance create recovery on native Prisma with handwritten tables", () => {
  const taskVersions = new Map<string, string>();
  const taskRequest = async (key: string, expected: string, body: Record<string, string>) => {
    if (!taskVersions.has(key)) taskVersions.set(key, (await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).updatedAt.toISOString());
    return updateTask(new Request("http://localhost/api/housekeeping/task", { method: "PUT", headers: { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": state.hotelId, "x-expected-actor-id": state.userId, "x-expected-task-status": expected, "x-expected-task-updated-at": taskVersions.get(key)! }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "task" }) }); };
  async function seedTask(status = "NEEDS_CLEANING", roomStatus = "DIRTY") {
    taskVersions.clear();
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel-a','101','type',$1::"RoomStatus",true)`, roomStatus);
    await db.$executeRawUnsafe(`INSERT INTO "HousekeepingTask" (id,"hotelId","roomId",status,priority) VALUES ('task','hotel-a','room',$1::"HousekeepingStatus",'normal')`, status);
  }
  it("reads ticket, room and staff from one repeatable snapshot and rejects stale read context", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room','hotel-a','101','type','DIRTY',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('staff','Original Name',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('membership','hotel-a','staff','TECHNICIAN','ACTIVE')`);
    await db.$executeRawUnsafe(`INSERT INTO "MaintenanceTicket" (id,"hotelId","roomId",title,priority,status,"assigneeId") VALUES ('ticket','hotel-a','room','Repair','normal','OPEN','staff')`);
    expect((await get(new Request("http://localhost/api/maintenance", { headers: { "x-expected-hotel-id": "hotel-b" } }))).status).toBe(409);
    expect((await get(new Request("http://localhost/api/maintenance", { headers: { "x-expected-actor-id": "other" } }))).status).toBe(409);
    let read!: () => void, release!: () => void; const seen = new Promise<void>(r => { read = r; });
    snapshotGate = { read, release: new Promise<void>(r => { release = r; }) };
    const pending = get(new Request("http://localhost/api/maintenance")); await seen;
    await db.$executeRaw`UPDATE "Room" SET number='202' WHERE id='room'`;
    await db.$executeRaw`UPDATE "User" SET name='Changed Name' WHERE id='staff'`;
    release(); const response = await pending; snapshotGate = null;
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json())[0]).toMatchObject({ roomNumber: "101", assigneeName: "Original Name" });
    const latest = await (await get(new Request("http://localhost/api/maintenance"))).json();
    expect(latest[0]).toMatchObject({ roomNumber: "202", assigneeName: "Changed Name" });
    const board = await page(); expect(board.props.initialTickets[0]).toMatchObject({ roomNumber: "202", assigneeName: "Changed Name" });
  }, 20000);
  it("masks foreign and missing room, type and assignee links in both board and API", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "RoomType" VALUES ('local-type','hotel-a','Standard'),('foreign-type','hotel-b','SECRET TYPE')`);
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('local','hotel-a','101','local-type','DIRTY',true),('bad-type','hotel-a','102','foreign-type','DIRTY',true),('foreign','hotel-b','SECRET ROOM','foreign-type','DIRTY',true),('inactive','hotel-a','103','local-type','DIRTY',false)`);
    await db.$executeRawUnsafe(`INSERT INTO "HousekeepingTask" (id,"hotelId","roomId",status,priority,"assigneeId") VALUES ('one','hotel-a','local','NEEDS_CLEANING','normal','foreign-user'),('two','hotel-a','foreign','NEEDS_CLEANING','normal',NULL),('three','hotel-a','missing','NEEDS_CLEANING','normal',NULL),('four','hotel-a','bad-type','NEEDS_CLEANING','normal',NULL),('five','hotel-a','inactive','NEEDS_CLEANING','normal',NULL),('six','hotel-b','foreign','NEEDS_CLEANING','normal',NULL)`);
    const res = await listTasks(new Request("http://localhost/api/housekeeping")); expect(res.status).toBe(200); expect(res.headers.get("cache-control")).toBe("no-store");
    const rows = await res.json(); expect(rows).toHaveLength(5);
    expect(rows.find((r: any) => r.id === "one")).toMatchObject({ roomNumber: "101", assigneeId: null, assigneeUnavailable: true });
    for (const id of ["two", "three", "five"]) expect(rows.find((r: any) => r.id === id)).toMatchObject({ roomId: null, roomLinkInvalid: true });
    expect(rows.find((r: any) => r.id === "four")).toMatchObject({ roomNumber: "102", roomTypeUnavailable: true });
    expect(JSON.stringify(rows)).not.toContain("SECRET"); expect(JSON.stringify(rows)).not.toContain("foreign-user");
    const page = await housekeepingPage(); expect(JSON.stringify(page.props)).not.toContain("SECRET");
    expect((await listTasks(new Request("http://localhost/api/housekeeping", { headers: { "x-expected-hotel-id": "hotel-b" } }))).status).toBe(409);
  });
  it("rejects mutation on foreign and missing room links", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('foreign','hotel-b','SECRET','type','DIRTY',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "HousekeepingTask" (id,"hotelId","roomId",status,priority) VALUES ('task','hotel-a','foreign','NEEDS_CLEANING','normal')`);
    taskVersions.clear(); expect((await taskRequest("foreign-key", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(409);
    await db.$executeRawUnsafe(`UPDATE "HousekeepingTask" SET "roomId"='missing' WHERE id='task'`);
    expect((await taskRequest("missing-key", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(409);
    expect(await db.auditLog.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
  });
  it.each(["inspection", "hold"] as const)("coordinates final inspection and a maintenance hold when %s locks first", async first => {
    await seedTask("READY_FOR_INSPECTION", "CLEANING");
    const expectedTime = (await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).updatedAt.toISOString();
    taskVersions.set("inspection-race", expectedTime);
    const inspect = () => taskRequest("inspection-race", "READY_FOR_INSPECTION", { status: "READY" });
    const hold = () => post(new Request("http://localhost/api/maintenance", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "hold-race", "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" }, body: JSON.stringify({ title: "Leaking sink", roomId: "room", priority: "normal", takeOutOfService: true }) }));
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const a = first === "inspection" ? inspect() : hold(); await locked;
    const b = first === "inspection" ? hold() : inspect(); await waiting; release();
    const [winner, loser] = await Promise.all([a, b]); gate = null;
    expect(winner.status).toBe(first === "inspection" ? 200 : 201); expect([201, 200, 409]).toContain(loser.status);
    if (first === "inspection") { expect((await hold()).status).toBe(loser.status === 201 ? 200 : 201); expect((await inspect()).status).toBe(200); }
    else { expect((await inspect()).status).toBe(409); expect((await hold()).status).toBe(200); }
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room", hotelId: "hotel-a" } } })).status).toBe("MAINTENANCE");
    expect(await db.maintenanceTicket.count({ where: { roomId: "room", status: "OPEN" } })).toBe(1);
    expect((await db.housekeepingTask.findUniqueOrThrow({ where: { id: "task" } })).status).toBe(first === "inspection" ? "READY" : "READY_FOR_INSPECTION");
    const ticket = await db.maintenanceTicket.findFirstOrThrow({ where: { roomId: "room" } });
    const complete = () => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "idempotency-key": "repair-complete", "x-expected-ticket-updated-at": ticket.updatedAt.toISOString(), "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" }, body: JSON.stringify({ status: "COMPLETED" }) }), { params: Promise.resolve({ id: ticket.id }) });
    expect((await complete()).status).toBe(200); expect((await complete()).status).toBe(200);
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room", hotelId: "hotel-a" } } })).status).toBe("DIRTY");
    const tasks = await db.housekeepingTask.findMany({ where: { roomId: "room", status: { not: "READY" } } }); expect(tasks).toHaveLength(1); expect(tasks[0].status).toBe("NEEDS_CLEANING");
    const step = async (key: string, expected: string, status: string) => {
      const task = await db.housekeepingTask.findUniqueOrThrow({ where: { id: tasks[0].id } });
      return updateTask(new Request(`http://localhost/api/housekeeping/${task.id}`, { method: "PUT", headers: { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a", "x-expected-task-status": expected, "x-expected-task-updated-at": task.updatedAt.toISOString() }, body: JSON.stringify({ status }) }), { params: Promise.resolve({ id: task.id }) });
    };
    expect((await step("clean-start", "NEEDS_CLEANING", "IN_PROGRESS")).status).toBe(200);
    expect((await step("clean-inspect", "IN_PROGRESS", "READY_FOR_INSPECTION")).status).toBe(200);
    expect((await step("clean-ready", "READY_FOR_INSPECTION", "READY")).status).toBe(200);
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room", hotelId: "hotel-a" } } })).status).toBe("AVAILABLE");
  }, 20000);
  it("serializes concurrent same-key inspection failures without duplicate maintenance", async () => {
    await seedTask("READY_FOR_INSPECTION", "CLEANING");
    const expectedTime = (await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).updatedAt.toISOString(); taskVersions.set("race", expectedTime);
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const body = { status: "NEEDS_CLEANING", maintenanceIssue: "Leaking sink" };
    const first = taskRequest("race", "READY_FOR_INSPECTION", body); await locked; const second = taskRequest("race", "READY_FOR_INSPECTION", body); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect([200, 409]).toContain(responses[1].status);
    expect((await taskRequest("race", "READY_FOR_INSPECTION", body)).status).toBe(200);
    expect(await db.maintenanceTicket.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count()).toBe(1);
  }, 20000);
  it("enforces active same-hotel assignment and rolls back if assignment audit fails", async () => {
    await seedTask();
    await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('local-user','Local Staff',true),('foreign-user','Secret Staff',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('local-member','hotel-a','local-user','HOUSEKEEPER','ACTIVE'),('foreign-member','hotel-b','foreign-user','HOUSEKEEPER','ACTIVE')`);
    expect((await taskRequest("foreign-assignee", "NEEDS_CLEANING", { assigneeId: "foreign-user" })).status).toBe(400);
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_assignment CHECK (action <> 'HOUSEKEEPING_ASSIGNMENT_CHANGED')`);
    try { await expect(taskRequest("assign", "NEEDS_CLEANING", { assigneeId: "local-user" })).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_assignment'); }
    expect((await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).assigneeId).toBeNull();
    expect((await taskRequest("assign", "NEEDS_CLEANING", { assigneeId: "local-user" })).status).toBe(200);
    expect((await taskRequest("assign", "NEEDS_CLEANING", { assigneeId: "local-user" })).status).toBe(200);
    expect(await db.auditLog.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
  });
  it("runs and recovers the cleaning-to-inspection-to-ready workflow, protecting prior replies", async () => {
    await seedTask();
    expect((await taskRequest("start", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(200);
    expect((await taskRequest("inspect", "IN_PROGRESS", { status: "READY_FOR_INSPECTION" })).status).toBe(200);
    expect((await taskRequest("ready", "READY_FOR_INSPECTION", { status: "READY" })).status).toBe(200);
    expect((await taskRequest("start", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(200);
    expect((await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).status).toBe("READY");
    expect((await db.room.findFirstOrThrow({ where: { id: "room" } })).status).toBe("AVAILABLE");
    expect(await db.auditLog.count()).toBe(3); expect(await db.inventoryRequest.count()).toBe(3);
    expect((await taskRequest("stale", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(409);
    state.userId = "other"; expect((await taskRequest("start", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(409); state.userId = "user-a";
  });
  it("atomically records inspection failure and does not duplicate a repair on retry", async () => {
    await seedTask("READY_FOR_INSPECTION", "CLEANING");
    const body = { status: "NEEDS_CLEANING", maintenanceIssue: "Leaking sink" };
    expect((await taskRequest("defect", "READY_FOR_INSPECTION", body)).status).toBe(200);
    expect((await taskRequest("defect", "READY_FOR_INSPECTION", body)).status).toBe(200);
    expect(await db.maintenanceTicket.count()).toBe(1); expect(await db.auditLog.count()).toBe(1);
    expect((await db.room.findFirstOrThrow({ where: { id: "room" } })).status).toBe("MAINTENANCE");
    expect((await taskRequest("different", "READY_FOR_INSPECTION", body)).status).toBe(409);
  });
  it("rolls back a task, room and audit when recovery storage fails", async () => {
    await seedTask(); await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_task CHECK (operation <> 'HOUSEKEEPING_UPDATE')`);
    try { await expect(taskRequest("failure", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_task'); }
    expect((await db.housekeepingTask.findFirstOrThrow({ where: { id: "task" } })).status).toBe("NEEDS_CLEANING");
    expect((await db.room.findFirstOrThrow({ where: { id: "room" } })).status).toBe("DIRTY");
    expect(await db.auditLog.count()).toBe(0); expect((await taskRequest("failure", "NEEDS_CLEANING", { status: "IN_PROGRESS" })).status).toBe(200);
  });
  it("scopes malformed room links and inactive room options in both API and initial page", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('local','hotel-a','101','type','AVAILABLE',true),('inactive','hotel-a','102','type','AVAILABLE',false),('foreign','hotel-b','SECRET','type','AVAILABLE',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "MaintenanceTicket" (id,"hotelId","roomId",title,priority,status) VALUES ('local-ticket','hotel-a','local','Local','normal','OPEN'),('inactive-ticket','hotel-a','inactive','Inactive','normal','OPEN'),('foreign-ticket','hotel-a','foreign','Broken','normal','OPEN'),('missing-ticket','hotel-a','missing','Missing','normal','OPEN'),('other-ticket','hotel-b','foreign','Foreign ticket','normal','OPEN')`);
    const response = await get(new Request("http://localhost/api/maintenance")); expect(response.status).toBe(200);
    const rows = await response.json();
    expect(rows).toHaveLength(4);
    expect(rows.find((t: any) => t.id === "local-ticket")).toMatchObject({ roomId: "local", roomNumber: "101" });
    expect(rows.find((t: any) => t.id === "inactive-ticket")).toMatchObject({ roomId: "inactive", roomNumber: "102" });
    for (const id of ["foreign-ticket", "missing-ticket"]) expect(rows.find((t: any) => t.id === id)).toMatchObject({ roomId: null, roomNumber: null, roomLinkInvalid: true });
    expect(JSON.stringify(rows)).not.toContain("SECRET");
    const element = await page();
    const props = element.props as { initialTickets: any[]; rooms: any[] };
    expect(props.initialTickets.find(t => t.id === "foreign-ticket")).toMatchObject({ roomId: null, roomNumber: null, roomLinkInvalid: true });
    expect(props.initialTickets.find(t => t.id === "inactive-ticket")).toMatchObject({ roomId: "inactive", roomNumber: "102" });
    expect(props.rooms).toEqual([{ id: "local", number: "101" }]);
    expect(JSON.stringify(props)).not.toContain("SECRET");
  });
  it("masks unavailable assignees on list, page, update and replay without erasing the saved assignment", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('foreign-user','Secret Name',true),('local-user','Local Person',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('foreign-m','hotel-b','foreign-user','TECHNICIAN','ACTIVE'),('local-m','hotel-a','local-user','TECHNICIAN','ACTIVE')`);
    const created = await post(req("assignee-key")); const ticket = await created.json();
    await db.$executeRaw`UPDATE "MaintenanceTicket" SET "assigneeId"='foreign-user' WHERE id=${ticket.id}`;
    const list = await (await get(new Request("http://localhost/api/maintenance"))).json();
    expect(list[0]).toMatchObject({ assigneeId: null, assigneeName: null, assigneeUnavailable: true });
    const element = await page();
    const props = element.props as { initialTickets: any[]; staff: any[] };
    expect(props.initialTickets[0]).toMatchObject({ assigneeId: null, assigneeName: null, assigneeUnavailable: true });
    expect(JSON.stringify(props)).not.toContain("foreign-user");
    const replay = await post(req("assignee-key")); expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ assigneeId: null, assigneeUnavailable: true });
    const original = await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } });
    const update = () => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "content-type": "application/json", "idempotency-key": "safe-assignee-update", "x-expected-ticket-updated-at": original.updatedAt.toISOString() }, body: JSON.stringify({ status: "IN_PROGRESS" }) }), { params: Promise.resolve({ id: ticket.id }) });
    const response = await update(); expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ assigneeId: null, assigneeUnavailable: true });
    expect((await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } })).assigneeId).toBe("foreign-user");
    const repeated = await update(); expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ assigneeId: null, assigneeUnavailable: true });
    const assign = await put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ assigneeId: "local-user" }) }), { params: Promise.resolve({ id: ticket.id }) });
    expect(assign.status).toBe(200);
    expect(await assign.json()).toMatchObject({ assigneeId: "local-user", assigneeUnavailable: false });
    expect((await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } })).assigneeId).toBe("local-user");
  });
  it("fails closed on updates and keyed replay when a ticket has a foreign room link", async () => {
    const created = await post(req("corrupt-room-key")); expect(created.status).toBe(201); const ticket = await created.json();
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('foreign','hotel-b','SECRET','type','MAINTENANCE',true)`);
    await db.$executeRaw`UPDATE "MaintenanceTicket" SET "roomId"='foreign' WHERE id=${ticket.id}`;
    const replay = await post(req("corrupt-room-key")); expect(replay.status).toBe(409);
    const update = await put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "COMPLETED" }) }), { params: Promise.resolve({ id: ticket.id }) });
    expect(update.status).toBe(409);
    expect(JSON.stringify(await update.json())).not.toContain("foreign");
    expect((await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("OPEN");
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "foreign", hotelId: "hotel-b" } } })).status).toBe("MAINTENANCE");
    expect(await db.housekeepingTask.count()).toBe(0);
  });
  it("commits once, replays the same ticket and rejects conflicting payload", async () => {
    const first = await post(req("ticket-key")); expect(first.status).toBe(201); const firstBody = await first.json();
    const replay = await post(req("ticket-key")); expect(replay.status).toBe(200); expect((await replay.json()).id).toBe(firstBody.id);
    expect((await post(req("ticket-key", "Different"))).status).toBe(409);
    expect(await db.$queryRawUnsafe('SELECT id FROM "MaintenanceTicket"')).toHaveLength(1);
    expect(await db.$queryRawUnsafe('SELECT id FROM "AuditLog"')).toHaveLength(1);
  });
  it("prevents cross-user and stale-hotel retries and keeps hotels isolated", async () => {
    expect((await post(req("ticket-key"))).status).toBe(201);
    state.userId = "user-b"; expect((await post(req("ticket-key"))).status).toBe(409);
    expect((await post(req("other-key", "Leaking tap", { "x-expected-actor-id": "user-a" }))).status).toBe(409);
    state.hotelId = "hotel-b"; expect((await post(req("other-key", "Leaking tap", { "x-expected-hotel-id": "hotel-a" }))).status).toBe(409);
    expect((await post(req("ticket-key"))).status).toBe(201);
  });
  it("rolls the ticket back if the audit fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail CHECK (action <> 'MAINTENANCE_CREATED')`);
    try { await expect(post(req("ticket-key"))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail'); }
    expect(await db.$queryRawUnsafe('SELECT id FROM "MaintenanceTicket"')).toHaveLength(0);
  });
  it("keeps one room hold and ticket when same-key room creates compete", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room-a','hotel-a','101','type','AVAILABLE',true)`);
    const createRoom = () => post(new Request("http://localhost/api/maintenance", { method: "POST", headers: { "idempotency-key": "room-key" }, body: JSON.stringify({ title: "Leak", roomId: "room-a", priority: "normal", takeOutOfService: true }) }));
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = createRoom(); await locked; const second = createRoom(); await waiting; release();
    const results = await Promise.all([first, second]); gate = null;
    expect(results[0].status).toBe(201); expect([200, 409]).toContain(results[1].status);
    expect((await createRoom()).status).toBe(200);
    expect(await db.maintenanceTicket.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_CREATED" } })).toBe(1);
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room-a", hotelId: "hotel-a" } } })).status).toBe("MAINTENANCE");
  }, 15000);
  it("replays a room hold and a completed repair without duplicate housekeeping tasks", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "Room" (id,"hotelId",number,"roomTypeId",status,"isActive") VALUES ('room-a','hotel-a','101','type','AVAILABLE',true)`);
    const createRoom = () => post(new Request("http://localhost/api/maintenance", { method: "POST", headers: { "idempotency-key": "room-key" }, body: JSON.stringify({ title: "Leak", roomId: "room-a", priority: "normal", takeOutOfService: true }) }));
    const created = await createRoom(); expect(created.status).toBe(201); const ticket = await created.json();
    expect((await createRoom()).status).toBe(200);
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room-a", hotelId: "hotel-a" } } })).status).toBe("MAINTENANCE");
    const complete = () => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "idempotency-key": "complete-key", "x-expected-ticket-updated-at": new Date(ticket.updatedAt).toISOString() }, body: JSON.stringify({ status: "COMPLETED" }) }), { params: Promise.resolve({ id: ticket.id }) });
    expect((await complete()).status).toBe(200); expect((await complete()).status).toBe(200);
    expect((await db.room.findUniqueOrThrow({ where: { id_hotelId: { id: "room-a", hotelId: "hotel-a" } } })).status).toBe("DIRTY");
    expect(await db.housekeepingTask.count({ where: { roomId: "room-a", status: "NEEDS_CLEANING" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_UPDATE_REQUEST" } })).toBe(1);
  });
  it("recovers an update without overwriting a newer change, and rejects a stale new request", async () => {
    const created = await post(req("create-key")); const ticket = await created.json();
    const version = new Date(ticket.updatedAt).toISOString();
    const update = (key: string, status: string, expected = version, actor = "user-a") => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "idempotency-key": key, "x-expected-ticket-updated-at": expected, "x-expected-actor-id": actor, "x-expected-hotel-id": "hotel-a" }, body: JSON.stringify({ status }) }), { params: Promise.resolve({ id: ticket.id }) });
    expect((await update("update-key", "IN_PROGRESS")).status).toBe(200);
    const changed = await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect((await update("next-key", "WAITING_PARTS", changed.updatedAt.toISOString())).status).toBe(200);
    const replay = await update("update-key", "IN_PROGRESS"); expect(replay.status).toBe(200); expect((await replay.json()).status).toBe("WAITING_PARTS");
    expect((await update("update-key", "COMPLETED")).status).toBe(409);
    expect((await update("stale-key", "COMPLETED")).status).toBe(409);
    expect((await update("other-key", "COMPLETED", version, "user-b")).status).toBe(409);
    state.userId = "user-b"; expect((await update("update-key", "IN_PROGRESS", version, "user-b")).status).toBe(409);
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_UPDATE_REQUEST" } })).toBe(2);
  });
  it("serializes competing updates with one key and resolves an uncertain loser", async () => {
    const ticket = await (await post(req("create-key"))).json();
    const update = () => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "idempotency-key": "update-key", "x-expected-ticket-updated-at": new Date(ticket.updatedAt).toISOString() }, body: JSON.stringify({ status: "IN_PROGRESS" }) }), { params: Promise.resolve({ id: ticket.id }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = update(); await locked; const second = update(); await waiting; release();
    const results = await Promise.all([first, second]); gate = null;
    expect(results[0].status).toBe(200); expect([200, 409]).toContain(results[1].status);
    expect((await update()).status).toBe(200);
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_UPDATE_REQUEST" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_STATUS_CHANGED" } })).toBe(1);
  }, 15000);
  it("rolls back the update when its recovery audit cannot be written", async () => {
    const ticket = await (await post(req("create-key"))).json();
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_update_fail CHECK (action <> 'MAINTENANCE_UPDATE_REQUEST')`);
    const update = () => put(new Request(`http://localhost/api/maintenance/${ticket.id}`, { method: "PUT", headers: { "idempotency-key": "update-key", "x-expected-ticket-updated-at": new Date(ticket.updatedAt).toISOString() }, body: JSON.stringify({ status: "IN_PROGRESS" }) }), { params: Promise.resolve({ id: ticket.id }) });
    try { await expect(update()).rejects.toThrow(); } finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_update_fail'); }
    expect((await db.maintenanceTicket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("OPEN");
    expect(await db.auditLog.count({ where: { action: "MAINTENANCE_STATUS_CHANGED" } })).toBe(0);
    expect((await update()).status).toBe(200);
  });
  it("serializes concurrent retries and resolves the winner with the same key", async () => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const firstLocked = new Promise<void>(resolve => { acquired = resolve; });
    const secondWaiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = post(req("ticket-key"));
    await firstLocked;
    const second = post(req("ticket-key"));
    await secondWaiting; release();
    const attempts = await Promise.allSettled([first, second]); gate = null;
    expect(attempts[0].status).toBe("fulfilled");
    if (attempts[0].status === "fulfilled") expect(attempts[0].value.status).toBe(201);
    expect(attempts[1].status).toBe("fulfilled");
    if (attempts[1].status === "fulfilled") expect([200, 409]).toContain(attempts[1].value.status);
    expect((await post(req("ticket-key"))).status).toBe(200);
    expect(await db.$queryRawUnsafe('SELECT id FROM "MaintenanceTicket"')).toHaveLength(1);
    expect(await db.$queryRawUnsafe('SELECT id FROM "AuditLog"')).toHaveLength(1);
  });
});
