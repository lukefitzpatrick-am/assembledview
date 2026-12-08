CREATE TABLE "pacing_page_opens" (
	"email" text NOT NULL,
	"page" text NOT NULL,
	"day" date NOT NULL,
	"opens" integer DEFAULT 1 NOT NULL,
	"last_opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pacing_page_opens_pkey" PRIMARY KEY("email","page","day"),
	CONSTRAINT "pacing_page_opens_email_check" CHECK ("pacing_page_opens"."email" = lower(btrim("pacing_page_opens"."email")) AND char_length("pacing_page_opens"."email") BETWEEN 3 AND 320),
	CONSTRAINT "pacing_page_opens_page_check" CHECK ("pacing_page_opens"."page" IN ('today', 'lines', 'line', 'campaigns', 'data-issues', 'relabels')),
	CONSTRAINT "pacing_page_opens_opens_check" CHECK ("pacing_page_opens"."opens" > 0)
);
