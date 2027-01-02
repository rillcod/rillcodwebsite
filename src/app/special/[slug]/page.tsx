import { programmeMetadata, ProgrammePage, type ProgrammeProps } from '@/components/special-programs/ProgrammePage';

// Places left change with every registration, so this page is made fresh each time.
export const dynamic = 'force-dynamic';
export const generateMetadata = programmeMetadata;

export default function SpecialProgramPageRoute(props: ProgrammeProps) {
  return <ProgrammePage {...props} at="/special" />;
}
