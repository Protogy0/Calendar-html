// Sample company used in demo mode (no Supabase settings).
import { startOfWeek, weekDates, dayIndex, staffConflict } from './roster';

const ORG = 'demo-org';

export function seedDemo() {
  let n = 0;
  const id = p => `${p}-${++n}`;
  const row = r => ({ org_id: ORG, created_at: new Date().toISOString(), ...r });

  const houses = [
    row({ id: id('house'), name: 'Oak House', address: '12 Oak St', sort_order: 0 }),
    row({ id: id('house'), name: 'Banksia House', address: '4 Banksia Rd', sort_order: 1 }),
  ];
  const wings = [
    row({ id: id('wing'), house_id: houses[0].id, name: 'East Wing', sort_order: 0 }),
    row({ id: id('wing'), house_id: houses[0].id, name: 'West Wing', sort_order: 1 }),
    row({ id: id('wing'), house_id: houses[1].id, name: 'North Wing', sort_order: 0 }),
    row({ id: id('wing'), house_id: houses[1].id, name: 'Memory Care', sort_order: 1 }),
  ];
  const roles = [
    row({ id: id('role'), name: 'Registered Nurse', color: '#7c3aed' }),
    row({ id: id('role'), name: 'Enrolled Nurse', color: '#0891b2' }),
    row({ id: id('role'), name: 'Carer', color: '#059669' }),
  ];
  const [rn, en, carer] = roles;

  const t = (role, name, start, end, sort) =>
    row({ id: id('tpl'), role_id: role.id, name, start_time: start, end_time: end, sort_order: sort });
  const templates = [
    t(rn, 'RN AM', '07:00', '15:00', 0),
    t(rn, 'RN PM', '15:00', '22:00', 1),
    t(rn, 'RN Night', '22:00', '07:00', 2),
    t(en, 'EN AM', '07:00', '15:00', 0),
    t(carer, 'AM', '07:00', '15:00', 0),
    t(carer, 'PM', '15:00', '22:00', 1),
    t(carer, 'Night', '22:00', '07:00', 2),
  ];
  const [rnAm, rnPm, rnNight, enAm, cAm, cPm, cNight] = templates;
  const weekdays = [0, 1, 2, 3, 4];
  const all = [0, 1, 2, 3, 4, 5, 6];

  const req = (wing, tpl, count, days = all) =>
    row({ id: id('req'), wing_id: wing.id, shift_template_id: tpl.id, required_count: count, days_of_week: days });
  const requirements = [];
  for (const w of wings) {
    requirements.push(req(w, cAm, 2), req(w, cPm, 2), req(w, cNight, 1));
  }
  requirements.push(
    req(wings[0], rnAm, 1), req(wings[0], rnPm, 1), req(wings[0], rnNight, 1),
    req(wings[2], rnAm, 1), req(wings[2], rnPm, 1), req(wings[2], rnNight, 1),
    req(wings[1], enAm, 1, weekdays), req(wings[3], enAm, 1, weekdays),
  );

  const people = [
    ['Priya', 'Sharma', rn, 0], ['Tom', 'Nguyen', rn, 0], ['Grace', 'Okafor', rn, 1], ['Liam', 'Walsh', rn, 1],
    ['Hannah', 'Lee', rn, 0], ['Mei', 'Chen', en, 0], ['Daniel', 'Costa', en, 1],
    ['Aisha', 'Khan', carer, 0], ['Ben', 'Taylor', carer, 0], ['Chloe', 'Martin', carer, 0],
    ['Dev', 'Patel', carer, 0], ['Ella', 'Brown', carer, 0], ['Finn', 'Murphy', carer, 0],
    ['Gita', 'Rai', carer, 1], ['Harry', 'Smith', carer, 1], ['Isla', 'Wilson', carer, 1],
    ['Jack', 'Moore', carer, 1], ['Kiri', 'Tane', carer, 1], ['Lucy', 'Evans', carer, 1],
    ['Mohammed', 'Ali', carer, 0], ['Nina', 'Rossi', carer, 1], ['Oscar', 'Hughes', carer, 0],
    ['Paula', 'Reyes', carer, 0], ['Quinn', 'Baker', carer, 0], ['Rosa', 'Diaz', carer, 0],
    ['Sam', 'Cooper', carer, 0], ['Tara', 'Singh', carer, 0], ['Umar', 'Farooq', carer, 0],
    ['Vera', 'Novak', carer, 1], ['Will', 'Turner', carer, 1], ['Xin', 'Zhao', carer, 1],
    ['Yasmin', 'Haddad', carer, 1], ['Zac', 'Bell', carer, 1], ['Amara', 'Obi', carer, 1],
    ['Joel', 'Park', rn, 0], ['Sofia', 'Greco', rn, 1], ['Ruby', 'Ward', en, 0], ['Max', 'Fischer', en, 1],
  ];
  const staff = people.map(([first, last, role, h]) => row({
    id: id('staff'), first_name: first, last_name: last, role_id: role.id,
    home_house_id: houses[h].id, email: `${first.toLowerCase()}@example.com`, phone: '', active: true,
  }));

  // Fill about four in five slots of this week, leaving visible gaps.
  const dates = weekDates(startOfWeek());
  const assignments = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const wingHouse = new Map(wings.map(w => [w.id, w.house_id]));
  for (const date of dates) {
    for (const r of requirements) {
      if (!r.days_of_week.includes(dayIndex(date))) continue;
      const tpl = templates.find(x => x.id === r.shift_template_id);
      for (let slot = 0; slot < r.required_count; slot++) {
        if (rand() < 0.2) continue;
        const pool = staff.filter(s =>
          s.role_id === tpl.role_id &&
          s.home_house_id === wingHouse.get(r.wing_id) &&
          !assignments.some(a => a.staff_id === s.id && a.date === date) &&
          !staffConflict({ staffId: s.id, date, template: tpl, assignments, templates, wings }));
        if (!pool.length) continue;
        const pick = pool[Math.floor(rand() * pool.length)];
        assignments.push(row({
          id: id('asg'), wing_id: r.wing_id, shift_template_id: tpl.id, date, staff_id: pick.id,
        }));
      }
    }
  }

  return { houses, wings, roles, shift_templates: templates, requirements, staff, assignments };
}
