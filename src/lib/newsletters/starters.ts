/** Ready layouts. Words in [square brackets] must be filled in before the newsletter can be sent. */
export const NEWSLETTER_STARTERS = [
  {
    id: 'resumption', label: 'New term begins', title: 'Welcome back to school',
    content: 'Dear Parents and Guardians,\n\nWe hope you had a restful holiday. Lessons begin again on **[resumption date]**.\n\n## What to bring\n\n- [item to bring]\n- A notebook and pen\n\n## What we will learn this term\n\n[topics for the term]\n\nPlease call us if you have any question. Thank you for your support.',
  },
  {
    id: 'exams', label: 'Tests and examination', title: 'Test and examination dates',
    content: 'Dear Parents and Guardians,\n\nHere are the dates for this term.\n\n- First Test: **[first test date]**\n- Second Test: **[second test date]**\n- Examination: **[examination date]**\n\nPlease help your child go over class notes for a short time each evening, and make sure they come on time.\n\nThank you.',
  },
  {
    id: 'event', label: 'Event invitation', title: 'You are invited: [event name]',
    content: 'Dear Parents and Guardians,\n\nYou are warmly invited to **[event name]**, where our students will show what they have made.\n\n- Date: [event date]\n- Time: [start time]\n- Place: [venue]\n\nYour presence means a lot to the children. We look forward to seeing you.',
  },
  {
    id: 'holiday', label: 'Holiday notice', title: 'Holiday notice',
    content: 'Dear Parents and Guardians,\n\nThe term ends on **[closing date]**. Lessons begin again on **[resumption date]**.\n\nResults can be seen in the portal once they are published.\n\nWe wish you and your family a happy holiday.',
  },
  {
    id: 'news', label: 'Monthly news', title: 'News for [month]',
    content: 'Dear Parents and Guardians,\n\n## What we did\n\n[main activity this month]\n\n## Well done\n\n[students or classes to celebrate]\n\n## Coming up\n\n- [next event and date]\n\nThank you for learning with us.',
  },
] as const;
