/**
 * Technical terms found the same way in postings, profiles and resumes. Used for
 * ATS keyword coverage, and by the honesty check: a tailored line can't name a
 * term its source doesn't.
 */

/** Canonical name, then other spellings. Matched without case unless noted. */
const TERMS: [string, ...string[]][] = [
  // Languages
  ["JavaScript", "JS", "ECMAScript", "ES6"],
  ["TypeScript", "TS"],
  ["Python"],
  ["Java"],
  ["C++", "CPP"],
  ["C#", "C sharp", "CSharp"],
  ["Go", "Golang"],
  ["Rust"],
  ["Ruby"],
  ["PHP"],
  ["Kotlin"],
  ["Swift"],
  ["Scala"],
  ["SQL"],
  ["HTML", "HTML5"],
  ["CSS", "CSS3"],
  ["Sass", "SCSS"],
  ["Bash", "shell scripting"],
  ["Dart"],
  ["MATLAB"],
  // Front end
  ["React", "React.js", "ReactJS"],
  ["React Native"],
  ["Next.js", "NextJS"],
  ["Vue", "Vue.js", "VueJS"],
  ["Angular", "AngularJS"],
  ["Svelte"],
  ["Redux"],
  ["Tailwind", "Tailwind CSS", "TailwindCSS"],
  ["Bootstrap"],
  ["jQuery"],
  ["Vite"],
  ["Webpack"],
  ["Flutter"],
  // Back end
  ["Node.js", "Node", "NodeJS"],
  ["Express", "Express.js", "ExpressJS"],
  ["NestJS"],
  ["Django"],
  ["Flask"],
  ["FastAPI"],
  ["Spring", "Spring Boot"],
  [".NET", "dotnet", "ASP.NET"],
  ["Ruby on Rails", "Rails"],
  ["Laravel"],
  ["GraphQL"],
  ["REST", "RESTful", "REST API", "REST APIs"],
  ["gRPC"],
  ["WebSockets", "WebSocket"],
  ["Microservices", "microservice"],
  // Data
  ["PostgreSQL", "Postgres"],
  ["MySQL"],
  ["SQLite"],
  ["MongoDB", "Mongo"],
  ["Redis"],
  ["DynamoDB"],
  ["Firebase", "Firestore"],
  ["Supabase"],
  ["Elasticsearch"],
  ["Kafka"],
  ["RabbitMQ"],
  ["Snowflake"],
  ["Spark", "Apache Spark"],
  ["Pandas"],
  ["NumPy"],
  ["Prisma"],
  ["Drizzle"],
  // AI
  ["Machine learning", "ML"],
  ["Deep learning"],
  ["LLM", "LLMs", "large language models", "large language model"],
  ["RAG", "retrieval-augmented generation"],
  ["NLP", "natural language processing"],
  ["PyTorch"],
  ["TensorFlow"],
  ["scikit-learn", "sklearn"],
  ["OpenAI"],
  ["LangChain"],
  ["Prompt engineering"],
  ["Computer vision"],
  // Cloud and DevOps
  ["AWS", "Amazon Web Services"],
  ["Azure", "Microsoft Azure"],
  ["GCP", "Google Cloud", "Google Cloud Platform"],
  ["Docker"],
  ["Kubernetes", "K8s"],
  ["Terraform"],
  ["CI/CD", "CI / CD", "continuous integration"],
  ["GitHub Actions"],
  ["Jenkins"],
  ["Linux"],
  ["Nginx"],
  ["Serverless"],
  ["Lambda", "AWS Lambda"],
  ["Vercel"],
  ["Heroku"],
  // Tools and practices
  ["Git"],
  ["GitHub"],
  ["GitLab"],
  ["Jira"],
  ["Figma"],
  ["Postman"],
  ["Agile"],
  ["Scrum"],
  ["TDD", "test-driven development"],
  ["Unit testing", "unit tests"],
  ["Jest"],
  ["Vitest"],
  ["Cypress"],
  ["Playwright"],
  ["Selenium"],
  ["JUnit"],
  ["Pytest"],
  ["OOP", "object-oriented programming", "object-oriented"],
  ["Data structures"],
  ["Algorithms"],
  ["System design"],
  ["Accessibility", "a11y", "WCAG"],
  ["Responsive design"],
  ["OAuth"],
  ["JWT"],
  ["Stripe"],
  ["Tableau"],
  ["Power BI"],
  ["Excel"],
];

/** Short or common words: only with their usual capitals, so "go to" isn't Go. */
const CASE_SENSITIVE = new Set(["Go", "Swift", "Spring", "Rust", "Ruby", "Express", "Node", "Rails", "Spark", "Lambda", "TS", "JS", "ML", "Git", "REST", "RAG", "Drizzle", "Vue", "Dart", "Excel"]);

export interface Term {
  name: string;
  pattern: RegExp;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Whole words, where a word may contain + # . and /: "C++" isn't "C", "Node.js" isn't "Node". */
export function makeTerm(name: string, aliases: string[] = []): Term {
  const sensitive = [name, ...aliases].filter((spelling) => CASE_SENSITIVE.has(spelling));
  const insensitive = [name, ...aliases].filter((spelling) => !CASE_SENSITIVE.has(spelling));
  const alternatives = (list: string[]) => list.map((s) => escape(s).replace(/\s+/g, "[\\s-]+")).join("|");
  const parts = [
    insensitive.length > 0 ? `(?i:${alternatives(insensitive)})` : "",
    sensitive.length > 0 ? alternatives(sensitive) : "",
  ].filter(Boolean);
  // A trailing "." only ends a sentence.
  return { name, pattern: new RegExp(`(?<![\\w+#./-])(?:${parts.join("|")})(?![\\w+#]|\\.\\w|/\\w)`, "u") };
}

const DICTIONARY = TERMS.map(([name, ...aliases]) => makeTerm(name, aliases));

/** The dictionary, plus skill names it doesn't have yet (from my profile). */
export function buildTerms(extra: string[] = []): Term[] {
  const known = new Set(DICTIONARY.flatMap((term) => [term.name.toLowerCase()]));
  const added = extra
    .map((name) => name.trim())
    .filter((name) => name.length > 1 && !DICTIONARY.some((term) => term.pattern.test(name)) && !known.has(name.toLowerCase()))
    .map((name) => makeTerm(name));
  return [...DICTIONARY, ...added];
}

/** The terms a text names, by canonical name, in the order they first appear. */
export function findTerms(text: string, terms: Term[] = DICTIONARY): string[] {
  return terms
    .map((term) => ({ name: term.name, index: text.search(term.pattern) }))
    .filter(({ index }) => index >= 0)
    .sort((a, b) => a.index - b.index)
    .map(({ name }) => name);
}

/**
 * Runs of digits, so "40 %", "40%" and "1,5" vs "1.5" compare the same. Digits right
 * after a letter are part of a name (D2L, EC2, OAuth2), not a number; "10x" still counts.
 */
export const findNumbers = (text: string) => text.match(/(?<!\p{L})\d+/gu) ?? [];
