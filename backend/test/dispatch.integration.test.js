const { test } = require('node:test');
const assert = require('node:assert/strict');

test('MySQL + HTTP: report to rescue completion, concurrency, ownership and reload', { skip: process.env.RUN_MYSQL_TESTS !== '1' }, async t => {
  const fixture = await require('../test-support/dispatch-fixture').createDispatchFixture();
  t.after(fixture.cleanup);
  const app = require('../src/app');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let token = '';
  async function request(url, body, headers = {}) {
    const response = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, payload: await response.json() };
  }
  assert.equal((await request('/reports/dispatch')).status, 401);
  assert.equal((await request('/reports/dispatch/manual', {})).status, 401);
  assert.equal((await request('/reports/mine')).status, 401);
  for (const action of ['review', 'assign', 'progress']) assert.equal((await request(`/reports/dispatch/1/${action}`, {})).status, 401);
  const login = await request('/auth/login', { email: 'dispatch-test@example.test', password: fixture.password });
  assert.equal(login.status, 200); token = login.payload.data.accessToken;
  const [first, second, third] = fixture.reports;
  const review = id => request(`/reports/dispatch/${id}/review`, { status: 'da_xac_minh', priority: 'cao' });
  const same = await Promise.all([review(first.id), review(first.id)]);
  assert.deepEqual(same.map(value => value.status).sort(), [200, 409]);
  assert.equal((await review(second.id)).status, 200);
  const assignments = await Promise.all([first, second].map(report => request(`/reports/dispatch/${report.id}/assign`, { members: ['1'], leader: '2', note: 'Liên hệ và kiểm tra hiện trường' })));
  assert.deepEqual(assignments.map(value => value.status).sort(), [200, 409]);
  const winner = assignments.findIndex(value => value.status === 200);
  const report = [first, second][winner];
  const losing = [first, second][1 - winner];
  assert.equal((await request(`/reports/dispatch/${losing.id}/assign`, { members: ['3'], leader: '2', note: 'Không được giao cùng nhân viên qua vị trí khác' })).status, 409);
  for (const [expectedStatus, status] of [['da_phan_cong', 'dang_di_chuyen'], ['dang_di_chuyen', 'dang_xu_ly'], ['dang_xu_ly', 'hoan_thanh']]) {
    const latest = (await request(`/reports/dispatch/${report.id}`)).payload.data;
    const result = await request(`/reports/dispatch/${report.id}/progress`, { expectedStatus, expectedRevision: String(latest.timeline[0].id), status, note: status === 'hoan_thanh' ? 'Đã đưa về trung tâm, bàn giao cho nhân viên tiếp nhận.' : 'Nhóm trưởng xác nhận qua điện thoại.' });
    assert.equal(result.status, 200, JSON.stringify(result.payload));
  }
  assert.equal((await request(`/reports/dispatch/${report.id}/progress`, { expectedStatus: 'dang_xu_ly', expectedRevision: '1', status: 'hoan_thanh', note: 'Cập nhật cũ' })).status, 409);
  assert.equal((await request(`/reports/dispatch/${losing.id}/assign`, { members: ['3'], leader: '2', note: 'Nhân viên đã hoàn thành ca trước' })).status, 200);
  assert.equal((await request(`/reports/dispatch/${third.id}/review`, { status: 'tu_choi', reason: 'Tin trùng, đã được tiếp nhận ở ca khác.' })).status, 200);
  const snapshot = await request(`/reports/dispatch/${report.id}`);
  assert.equal(snapshot.payload.data.rescue.status, 'hoan_thanh');
  assert.equal(snapshot.payload.data.timeline.length, 5);
  const changeGroup = async (members, leader) => {
    const latest = (await request(`/reports/dispatch/${losing.id}`)).payload.data;
    return request(`/reports/dispatch/${losing.id}/assign`, { members, leader, expectedStatus: 'da_phan_cong', expectedRevision: String(latest.timeline[0].id), note: 'Điều chỉnh nhóm theo xác nhận qua điện thoại.' });
  };
  assert.equal((await changeGroup(['3', '2'], '2')).status, 200);
  assert.equal((await changeGroup(['2'], '3')).status, 200);
  const released = (await request('/reports/dispatch')).payload.data.staff;
  assert.ok(released.filter(person => person.personId === '2').every(person => !person.busy));
  assert.equal((await changeGroup(['3', '2'], '2')).status, 200, 'previously removed membership can be reassigned without duplicate rows');
  const latestGroup = (await request(`/reports/dispatch/${losing.id}`)).payload.data;
  assert.equal((await request(`/reports/dispatch/${losing.id}/assign`, { members: ['3'], leader: '2', expectedStatus: 'da_phan_cong', expectedRevision: '1', note: 'Thay đổi từ hồ sơ cũ' })).status, 409);
  const canceled = await request(`/reports/dispatch/${losing.id}/progress`, { expectedStatus: 'da_phan_cong', expectedRevision: String(latestGroup.timeline[0].id), status: 'da_huy', note: 'Hiện trường đã được đơn vị khác xử lý.' });
  assert.equal(canceled.status, 200);
  assert.ok(canceled.payload.data.assignments.every(person => person.status === 'da_huy'));
  assert.ok((await request('/reports/dispatch')).payload.data.staff.every(person => !person.busy));
  async function phoneToken(phone) {
    const challenge = await request('/phone-otp/request', { phone });
    return (await request('/phone-otp/verify', { challengeId: challenge.payload.data.challengeId, code: challenge.payload.data.demoCode })).payload.data.token;
  }
  const myToken = await phoneToken('0900000000');
  const mine = await request('/reports/mine', null, { 'X-Phone-Verification': myToken });
  assert.equal(mine.status, 200); assert.equal(mine.payload.data.length, 3);
  assert.equal(mine.payload.data.find(row => row.id === report.id).rescue.status, 'hoan_thanh');
  for (const row of mine.payload.data) for (const key of ['phone', 'latitude', 'longitude', 'timeline', 'assignments', 'leader']) assert.equal(row[key], undefined);
  const other = await request('/reports/mine', null, { 'X-Phone-Verification': await phoneToken('0911111111') });
  assert.deepEqual(other.payload.data, []);
  await fixture.database.execute("UPDATE tin_bao SET sdt_xac_thuc_bang='sms' WHERE id=?", [third.id]);
  assert.equal((await request('/reports/mine', null, { 'X-Phone-Verification': myToken })).payload.data.length, 2, 'mock grants must never expose real SMS records');

  // Manual SIM report without GPS & photo opens a rescue case directly.
  const sim = await request('/reports/dispatch/manual', { source: 'cuoc_goi_sim', phone: '0988777666', locationText: 'Cổng chợ Đồng Xuân', description: 'Chó bị thương chân sau', priority: 'khan_cap', openCase: true });
  assert.equal(sim.status, 201, JSON.stringify(sim.payload));
  assert.equal(sim.payload.data.source, 'cuoc_goi_sim');
  assert.equal(sim.payload.data.latitude, null);
  assert.equal(sim.payload.data.longitude, null);
  assert.equal(sim.payload.data.hasPhoto, false);
  assert.equal(sim.payload.data.locationText, 'Cổng chợ Đồng Xuân');
  assert.equal(sim.payload.data.status, 'da_xac_minh');
  assert.equal(sim.payload.data.rescue.status, 'cho_phan_cong');

  // Internet call manual report is idempotent per callId and supports pending verification.
  const callIntake = { source: 'cuoc_goi_internet', callId: 'call-uuid-1', phone: '0977666555', locationText: 'Ngõ 45 Cầu Giấy', description: 'Mèo con kẹt ống nước', openCase: false };
  const firstCall = await request('/reports/dispatch/manual', callIntake);
  assert.equal(firstCall.status, 201, JSON.stringify(firstCall.payload));
  assert.equal(firstCall.payload.data.status, 'cho_xac_minh');
  assert.equal(firstCall.payload.data.rescue, null);
  const dupCall = await request('/reports/dispatch/manual', callIntake);
  assert.equal(dupCall.status, 201);
  assert.equal(dupCall.payload.data.id, firstCall.payload.data.id);
});
