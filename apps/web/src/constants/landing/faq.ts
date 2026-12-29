import type { FaqContent } from "@/types/landing/faq";
export const FAQ_CONTENT: FaqContent = {
  heading: "Questions about Kolaria",
  subcopy: "How the service is intended to work.",
  items: [
    {
      id: "what-is-geo",
      question: "What does Kolaria measure?",
      answer:
        "Kolaria helps you examine how a brand appears in answers to tracked questions. You can compare mentions, competitors and sources across the configured model routes.",
      defaultOpen: true,
    },
    {
      id: "traffic",
      question: "Can I distinguish website traffic from answer mentions?",
      answer:
        "Traffic attribution and model answer analysis are separate signals. A page request on its own does not prove that the page was cited.",
      defaultOpen: false,
    },
    {
      id: "write",
      question: "Can I use the findings to plan content?",
      answer:
        "The content tools help you review questions and opportunities, prepare briefs and draft material. Review the output before publishing it.",
      defaultOpen: false,
    },
    {
      id: "data",
      question: "How do I ask about data handling?",
      answer:
        "See the privacy notice and contact gsmmedia.ro@gmail.com for information about the configured providers, retention and available options.",
      defaultOpen: false,
    },
  ],
};
