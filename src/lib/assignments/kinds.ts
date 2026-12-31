/** The one list of kinds of work. Making, editing, listing and marking all read it. */
export const ASSIGNMENT_KINDS = [
  { value: 'homework', label: 'Home practice' },
  { value: 'classwork', label: 'Classwork' },
  { value: 'project', label: 'Project' },
  { value: 'coding', label: 'Coding work' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'exam', label: 'Exam' },
  { value: 'presentation', label: 'Presentation' },
  { value: 'essay', label: 'Essay' },
  { value: 'research', label: 'Research' },
  { value: 'lab', label: 'Practical' },
  { value: 'discussion', label: 'Class discussion' },
] as const;

export const QUESTION_KINDS = [
  { value: 'multiple_choice', label: 'Choose one answer' },
  { value: 'true_false', label: 'True or false' },
  { value: 'fill_blank', label: 'Fill the gap' },
  { value: 'essay', label: 'Write an answer' },
  { value: 'coding_blocks', label: 'Drag blocks into the gaps' },
  { value: 'block_sequence', label: 'Put blocks in order' },
] as const;

export function assignmentKindLabel(kind?: string | null): string {
  const value = String(kind || 'assignment').toLowerCase();
  const known = ASSIGNMENT_KINDS.find((k) => k.value === value);
  return known?.label ?? (value === 'cbt' ? 'Test' : value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' '));
}
