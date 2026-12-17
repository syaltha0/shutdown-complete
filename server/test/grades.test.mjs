import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessmentsBetween, awaitingScore, changeGradeScale, courseFromExam, emptyGrades, examsRepresentedByAssessments,
  gradeTotals, linkedAssessments, overallGrade, parseGradeNumber, projectedGrade, requiredGrade,
} from '../../client/src/lib/grades.ts';

const parts = [
  { id: 'quiz', name: 'Quiz', weight: 20, score: 85.5 },
  { id: 'midterm', name: 'Midterm', weight: 30, score: 80 },
  { id: 'final', name: 'Final', weight: 50 },
];
const totals = gradeTotals(parts);

const dated = (id, date, more) => ({ id, name: id, weight: 10, date, ...more });
const schedule = {
  ...emptyGrades(),
  courses: [
    { id: 'math', name: 'Math', parts: [
      dated('old', '2026-11-16'), dated('boundary', '2026-11-17'),
      dated('marked', '2026-11-29', { score: 0 }), dated('recent', '2026-11-30'),
      dated('today', '2026-12-01'), dated('exam', '2026-12-06', { examId: 'exam-1' }), dated('undated'),
    ] },
    { id: 'history', name: 'History', archived: true, parts: [dated('archived', '2026-11-30', { examId: 'exam-2' })] },
  ],
};

test('finds dated active assessments in an inclusive calendar window', () => {
  assert.deepEqual(
    assessmentsBetween(schedule, '2026-11-30', '2026-12-06').map(({ course, part, date }) => [course.id, part.id, date]),
    [['math', 'recent', '2026-11-30'], ['math', 'today', '2026-12-01'], ['math', 'exam', '2026-12-06']],
  );
  assert.deepEqual(assessmentsBetween(null, '2026-11-30', '2026-12-06'), []);
});

test('identifies exams to deduplicate by their linked assessment in the window', () => {
  const exams = [{ id: 'exam-1' }, { id: 'exam-2' }, { id: 'another-exam' }];
  assert.deepEqual(examsRepresentedByAssessments(assessmentsBetween(schedule, '2026-11-29', '2026-12-06'), exams), [exams[0]]);
  assert.deepEqual(examsRepresentedByAssessments(assessmentsBetween(schedule, '2026-11-29', '2026-12-01'), exams), []);
  assert.equal(linkedAssessments(schedule.courses).get('exam-2').course.id, 'history');
});

test('asks for unscored assessments from the past 14 days, most recent first', () => {
  assert.deepEqual(awaitingScore(schedule, '2026-12-01').map(({ part }) => part.id), ['recent', 'boundary']);
});

test('creates a dated, fully weighted course assessment linked by exam ID', () => {
  const exam = { id: 'ex-4', name: 'Algebra final', subject: ' Mathematics ', date: '2026-12-06' };
  assert.deepEqual(courseFromExam(exam, 'course-1', 'part-1'), {
    id: 'course-1', name: 'Mathematics',
    parts: [{ id: 'part-1', name: 'Algebra final', date: '2026-12-06', examId: 'ex-4', weight: 100 }],
  });
  assert.equal(courseFromExam({ ...exam, subject: ' ' }, 'course-1', 'part-1').name, exam.name);
});

test('averages scored weight, includes zero scores and normalizes off-total weights', () => {
  assert.equal(totals.average, 82.2);
  assert.equal(gradeTotals([{ ...parts[0], score: 0 }, parts[2]]).average, 0);
  assert.equal(gradeTotals([parts[2]]).average, undefined);
  const offTotal = gradeTotals([parts[0], { ...parts[2], weight: 30 }]);
  assert.equal(offTotal.total, 50);
  assert.equal(projectedGrade(offTotal, 80), 82.2);
  assert.equal(projectedGrade(gradeTotals([]), 80), undefined);
});

test('projects the final grade and computes the score needed on remaining assessments', () => {
  assert.equal(projectedGrade(totals, 75), 78.6);
  assert.deepEqual(requiredGrade(totals, 85, 100), { status: 'needed', score: 87.8 });
  assert.deepEqual(requiredGrade(totals, 91.1, 100), { status: 'needed', score: 100 });
  assert.deepEqual(requiredGrade(totals, 98, 100), { status: 'impossible', score: 100 });
  assert.deepEqual(requiredGrade(totals, 40, 100), { status: 'secured', score: 0 });
  assert.deepEqual(requiredGrade(gradeTotals(parts.slice(0, 2)), 83, 100), { status: 'impossible', score: 100 });
  assert.deepEqual(requiredGrade(gradeTotals([]), 80, 100), { status: 'noWeights' });
});

test('weights the overall grade by credits, defaulting to one credit', () => {
  const course = (score, credits) => ({ parts: [{ ...parts[0], score }], credits });
  assert.equal(overallGrade([course(90, 3), course(70, 1)]), 85);
  assert.equal(overallGrade([course(90), course(70)]), 80);
  assert.equal(overallGrade([course(90, 3), course(70), { ...course(0, 5), archived: true }, course(undefined, 20)]), 85);
  assert.equal(overallGrade([course(undefined)]), undefined);
});

test('accepts comma and dot decimals and clamps to the input range', () => {
  assert.equal(parseGradeNumber(' 85,5 ', 100), 85.5);
  assert.equal(parseGradeNumber('85.5', 100), 85.5);
  assert.equal(parseGradeNumber(',5', 4), 0.5);
  assert.equal(parseGradeNumber('4,1', 4), 4);
  assert.equal(parseGradeNumber('-2', 4), 0);
  assert.equal(parseGradeNumber('0', 100, 0.01), 0.01);
  for (const input of ['', '1,2.3', '1 000', '1e2', 'text']) assert.equal(parseGradeNumber(input, 100), undefined);
});

test('converts recorded scores, pass mark and targets proportionally when the scale changes', () => {
  const doc = { scale: { kind: 'percent', max: 100, pass: 50 }, courses: [{ parts, target: 75 }] };
  const converted = changeGradeScale(doc, 'gpa4', 4);
  assert.deepEqual(converted.scale, { kind: 'gpa4', max: 4, pass: 2 });
  assert.equal(converted.courses[0].parts[0].score, 3.42);
  assert.equal(converted.courses[0].parts[2].score, undefined);
  assert.equal(converted.courses[0].target, 3);
  assert.equal(doc.courses[0].parts[0].score, 85.5);
});
