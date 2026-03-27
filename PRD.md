# Meeting Audio English Assessment Tool

### Product Requirements Document

---

## 1. Problem

English proficiency is a meaningful signal in hiring decisions, but assessing it today is broken in two ways.

First, interviewers and hiring managers are not trained language assessors — their judgments are based on instinct and personal impression, which leads to inconsistency and potential bias. There is no structured, repeatable way for a non-specialist to evaluate a candidate's English against a recognized framework like CEFR.

Second, the one person on staff qualified to do this properly — the English teacher — is a bottleneck. Getting a real assessment means waiting, and that delay means assessments typically don't happen until later in the process, if at all.

The result: candidates often move through the entire interview stage without anyone knowing where they actually land on the CEFR scale (A1–C2). Decisions get made on vibes rather than evidence, and unqualified candidates can slip through or qualified ones get passed over unfairly.

---

## 2. Goal

A tool that takes a recording of an interview or meeting and produces a structured, CEFR-aligned English proficiency assessment — putting expert-quality evaluation in the hands of any interviewer, at the interview stage, without requiring the English teacher to be involved in every review.

The teacher's expertise is encoded into the assessment framework; the tool scales it.

This is the first use case of what could become a broader platform for extracting structured insight from meeting recordings.

---

## 3. Users

**Primary:** Hiring managers and interviewers who review candidates but have no formal language training. They need a clear, trustworthy output they can act on — not a raw transcript or linguistic jargon.

**Secondary:** The English teacher, who may audit or spot-check assessments, and whose expertise should inform what the assessment covers and how findings are expressed.

---

## 4. Requirements

### 4.1 Input

- Accept a recording (video or audio) of an interview or meeting.
- Accept a transcript of the recording alongside it.
- Both the audio and transcript are used as the basis for the assessment.

### 4.2 Assessment Output

- Produce a CEFR-aligned assessment (A1–C2) of the candidate's spoken English proficiency.
- Cover at minimum: overall CEFR level, vocabulary range, grammatical accuracy, fluency and coherence, and pronunciation notes.
- Output should be readable and actionable for a non-specialist — no linguistic jargon.
- If multiple speakers are present, the assessment should focus on the candidate. Per-speaker breakdown is a stretch goal.

### 4.3 LLM Provider

- The underlying model should be swappable so different providers can be tested and compared.
