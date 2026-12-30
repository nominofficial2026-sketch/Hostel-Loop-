import { requirePage } from "@/lib/server/page";
import { AdminStudents } from "@/components/features/admin/Students";
export const metadata = { title: "Students" };
export default async function Page() {
  await requirePage("students.edit", "students.import");
  return <AdminStudents />;
}
