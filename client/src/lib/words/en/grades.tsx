// Courses, assessments, and grades.

export const grades = {
  grades: {
    title: 'Grades', empty: 'Add a course to track your grades and plan for the assessments ahead.',
    addCourse: 'Add course', addFirst: 'Add your first course', useSubjects: 'Use exam subjects', untitled: 'Untitled course',
    addFromExams: 'Add from exams', importExam: (name: string) => `Add course from ${name}`,
    linkedExam: (name: string) => `Open the course linked to ${name}`,
    pendingScores: 'Assessment scores to enter', enterScore: (name: string) => `Enter score for ${name}`,
    moreScores: (count: number) => `+${count} more`,
    examScore: (score: string) => `Score ${score}`, examAverage: (average: string) => `Course average ${average}`,
    overall: 'Overall average', current: 'Current average', courses: 'Active courses', next: 'Next assessment', noGrade: '—',
    scale: 'Grading scale', percent: '0–100', gpa4: '4.0', custom: 'Custom', scaleMax: 'Maximum',
    courseName: 'Course name', target: 'Target', credits: 'Credits', completedWeight: 'Graded weight',
    completed: (value: string) => `${value}% graded`, targetValue: (value: string) => `Target ${value}`,
    needed: (value: string) => `Need ${value} on the rest`, secured: 'Target already secured',
    impossible: 'Target is out of reach', noWeights: 'Add weights to calculate what you need',
    weightWarning: (value: string) => `Weights add up to ${value}%. Aim for 100%.`,
    partName: 'Assessment', weight: 'Weight (%)', score: 'Score', date: 'Date',
    partGroup: (index: number) => `Assessment ${index}`, partField: (field: string, index: number) => `${field} · ${index}`,
    addPart: 'Add assessment', removePart: 'Remove assessment',
    assumedScore: 'If I average this on the rest', projected: (value: string) => `Projected final grade: ${value}`,
    archive: 'Archive', unarchive: 'Restore', archived: 'Archived courses',
    delete: 'Delete course', deleteQuestion: 'Delete this course?', deleteConfirm: 'Delete',
    deleteMessage: (name: string) => `All assessments and grades for ${name} will be deleted.`,
    loadError: 'Couldn’t load grades.',
  },
};
