export interface EvaluationRecord {
  callDate: string;
  evalDate: string;
  month: number;
  evaluator: string;
  agent: string;
  score: number;
  // Section 1 - Opening
  q1_1: string; // Used standard greeting
  q1_2: string; // Provided call monitoring/recording disclaimer
  q1_3: string; // Confirmed member name (guardian/caregiver) and member DOB
  q1_4: string; // Explained purpose of the call
  q1_5: string; // Confirmed member has not experienced a recent fall requiring additional assessment
  // Section 2 - During Call
  q2_1: string; // Made empathetic statements when appropriate
  q2_2: string; // Maintained professional social interaction and composure throughout the call
  q2_3: string; // Communication skill set(s)
  q2_4: string; // Focus on can-do language and respect for Sagility Care Management and customer
  q2_5: string; // Maintained control of the call
  q2_6: string; // Demonstrate effective listening skills
  // Section 3 - Closing
  q3_1: string; // Accurately identified barrier
  q3_2: string; // Made an effective and accurate recommendation(s)
}
