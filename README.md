# Exam Centre Portal

Generates the daily exam documents of an examination centre from the university
control-sheet PDFs. It was first made for the SSGM College of Engineering, Shegaon
centre (0312), whose papers are the templates. Any other college of Sant Gadge Baba
Amravati University enters its own name, centre code, letterhead and logo once, in a
[setup wizard](#first-run-setting-up-a-college), and they are printed instead:

| Document | File |
|---|---|
| परिशिष्ट-क diary + answer-book sheet (2 sheets per room, per scheme and per 40 rows) | `Form-C DD-MM-YYYY.xlsx` |
| Seating plan, one page per room | `SP DD-MM-YYYY.docx` |
| Centralized seating plan | `CP DD-MM-YYYY.docx` |
| Daily student attendance report with absent students | `Daily Student Attendance Report DD-MM-YYYY.docx` |
| Daily invigilation duty details | `Duty Details DD-MM-YYYY.docx` |
| Invigilator appointment letters, one page per invigilator (Assign Duty) | `Invigilator Duty Letters <dates>.docx` |
| Invigilator duty sign sheet, date-wise: one row per date and shift with all its invigilators, continued on the next page when full (Assign Duty) | `Invigilator Duty Sign <dates>.docx` |
| गठ्ठ्यांचे विवरणपत्रक: the answer-book bundle statement sent to the collection centre, one row per subject of the shift | `Answerbook Details DD-MM-YYYY.docx` |
| संक्षेपसूची: the abstract slip pasted on each bundle, one page per subject | `Abstract Slip DD-MM-YYYY.docx` |

Printed from the browser on A4, from the same seating as the seating plan (**Slips & Posters**):

| Print | Page |
|---|---|
| Bench slips: seat number, roll number and subject of each student | 24 slips on a sheet with cutting lines; each room starts a new sheet |
| Door notices: room number, date and time, and the roll numbers of each exam in the room | one page for each room |
| Corridor posters: an arrow to each room of an exam, e.g. BE SEM-I → Room D5/D106 | landscape, one for each exam, continued on another when its rooms do not fit |

The documents are produced by filling copies of the real sample files in
`server/templates/`, so fonts, borders, merged cells and print setup are
exactly those of the samples. Regenerating the 02-05-2026 sample reproduces
all five files cell for cell.

No OCR is used: the control-sheet PDFs (JasperReports) contain real text, which
is read with its coordinates, and every subject's roll list is checked against
the "Total No Of Candidate" printed on the page.

## Stack

- `server/` – Node.js + Express + MongoDB (Mongoose)
- `client/` – React (Vite)
- `shared/planner.js` – room/seat allocation and validation, bench slips and posters, used by both
- `shared/college.js` – the college's details: which are required, and the heading made from them

## Run

Requires Node.js 20+ and MongoDB running locally (`mongodb://127.0.0.1:27017`).

```bash
# once
cd server && npm install
cd ../client && npm install && npm run build

# start (serves the portal and the API)
cd ../server && npm start
# open http://localhost:4000
```

Development with hot reload (two terminals):

```bash
cd server && npm run dev      # API on :4000
cd client && npm run dev      # portal on http://localhost:5173 (proxies /api)
```

Environment variables (optional): `PORT` (default 4000), `MONGODB_URI`
(default `mongodb://127.0.0.1:27017/EMP`).

## First run: setting up a college

Each college has its own installation and database; there is no login. On an empty
database the portal opens with a setup wizard. Every step is saved, so it can be
closed and continued later; no document is made before it is finished.

1. **College** – name, short name, place and logo (PNG or JPG, up to 1 MB).
2. **Centre & letterhead** – centre code, the two heading lines of the documents (suggested
   from the name), the centre's name in Marathi, collection centre and exam control room.
3. **Classrooms** – room numbers and benches.
4. **Signatories** – Chief Invigilator and Officer In-Charge.
5. **Invigilators** – paste the staff list, one name on each line, the department after a comma
   (or copied from a spreadsheet). The list starts empty.
6. **Finish** – check the details and open the portal.

The logo, collection centre, control room, classrooms and invigilators can be left for
later. Everything can be changed in **Settings**. The logo is shown in the portal and on the
slips, notices and posters only: the university's papers keep their layout, with the
college's name and centre code in it.

A database from before the wizard is the SSGMCE centre's. It does not see the wizard, and its
documents stay exactly as the samples are until a detail is changed in **Settings → College**.

## Daily use

0. **Assign Duty** – before the exams: give each invigilator their dates and
   shifts (the department is filled in from Settings), then download the
   appointment letters and the duty sign sheet for the listed duties.
1. **Control sheets** – drop the season's PDFs, CBCS or NEP (e.g. `1st SEM-EX-CBCS-ALL.pdf`,
   `4TH ELPO NEP.pdf`). The extracted exam details and roll lists are shown for **review**;
   nothing is stored until you click **Confirm & save**. NEP sheets print the branch in
   "Name Of Examination", which cuts off the session and year: they are highlighted to be
   typed in, once for all the files that lack them.
2. **Generate documents**
   - *Exam day*: date, shift and time.
   - *Control sheets and subjects*: pick the subjects each control sheet has on this
     day (one or more, e.g. electives written together – a student in two of them is
     flagged); check the short name, paper code and REG/EX type.
   - *Documents*: one tab per file – **Form-C, Seating Plan (SP), Centralized Plan
     (CP), Daily Student Attendance Report, Duty Details, Answerbook Details, Abstract Slip**. Each tab asks only for what that file
     needs (rooms, seat arrangement, invigilators, absent students, signatories, answer-book bundles),
     shows what is still missing, and has its own **Download** button. Details
     entered once (e.g. rooms) are reused by the other tabs.
   - *Absent students*: upload the university attendance-sheet PDFs (e.g. `4th sem
     ELPO NEP.pdf`, one page per student) to read the students' names, then search each
     absent student by roll number or name – the name is filled in to be checked.
     Names are remembered for later exams.
   - *Slips & Posters*: needs only the rooms and seats. Choose an arrow (left, straight ahead,
     right) for each room, then print, or save as a PDF, from the browser's print dialog.
   - Every list to choose from (control sheets, subjects, classrooms, invigilators,
     departments, absent students) can be searched by typing.
3. The exam day is saved automatically when a file is downloaded (or with
   **Save progress**, or by printing) and listed under **History**, where it can be searched,
   reopened and changed, and its slips and posters printed.
4. **Settings** – subject short names / paper codes, rooms (number, Form-C sheet
   code, and the benches of each column, added one column at a time starting from the side opposite the entry, with
   a drawing of the room), shift timings, invigilator names (one by one, or a pasted list),
   the college (name, logo, centre code and letterhead), signatories and answer-book
   dispatch. Check the shift timings once before the first exam day.

## Rules taken from the samples

- A room is added by choosing the classroom and the number of students of each
  exam it seats; they are taken in roll-number order, or by the roll numbers
  entered for the room (ranges and single rolls, e.g. `22BO112337-22BO112400, 23BO110725`).
  Groups keep control-sheet order.
- Seating plan: one Seat No + Roll No pair per column of the room (the template has 5,
  up to 10 fit). Column 1 is the column farthest from the entry ("←ENTRY" is printed on the
  right, beside the last column), so students fill the room from the far side;
  each column can have its own number of benches, and seats are numbered down column 1,
  then column 2, and so on. Students are placed column by column from column 1: each
  column is filled to its last bench before the next one is started, exam groups one
  after another (24 + 11 students in 5 columns of 14 → 14 | 10 + 4 | 7 | 0 | 0), and the
  counts per column can still be changed by hand; unused seats are shaded grey, and so is the space
  below a shorter column. Rooms saved as rows × columns, or with only a capacity
  (5 columns), are read as columns of equal length.
- Same subject in consecutive rows is merged into one cell (SP, CP, Daily Student Attendance Report, Form-C).
- Form-C (as in the 08-10-2026 Form-C): a room gets one Form-C (diary + answer-book sheet) per
  course and scheme in it (BE CBCS, BE NEP, MBA CBCS, MBA NEW…; the semesters of one course and
  scheme share it). The diary has 40 rows; each subject's label is one cell merged
  down its rows (5 rows at least), with one blank row between subjects. A subject that does not
  fit, or a sixth subject (the answer-book sheet has 5 rows), carries on in the next Form-C, with
  the header and footer: sheets B6-1, B6-2, then B6-1(2), B6-2(2)…
- REG/EX comes from the PDF file name (`-EX-`), editable per subject.
- A group without absentees shows `NIL` in the Daily Student Attendance Report absent table.
- Answer-book dispatch (Answerbook Details and Abstract Slip): each subject of the
  shift sends one bundle by default, holding the answer books of the students
  present (its students less those marked absent for the Daily Student Attendance
  Report). The bundle codes are numbered from the letter number (`L-21` ->
  `L21-01`, `L21-02`...) and the statement totals the bundles in figures and in
  words. The centre number and name are filled in once in Settings -> College, the
  collection centre and letter number in Settings -> Signatories & dispatch; an exam
  day can still change them. Anything the portal does not hold (such as malpractice
  roll numbers) is left as the sample has it, as a line to fill in by hand. A letter
  number, letter date or collection centre that was left out is printed as such a line
  too; only the SSGMCE centre's older database keeps what the sample has there.
- Slips and posters: the seat numbers are those of the seating plan, and empty seats get no
  slip. The branches and schemes of a semester share its poster, which lists the roll
  numbers in each room. The text of a door notice is made smaller when a room has so many
  exams that it would not fit on its page; a list too long even for the smallest text
  continues on a second page.
