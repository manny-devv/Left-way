import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const journal = defineCollection({
  loader: glob({ base: "./src/content/journal", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    audio: z.string().optional(),
  }),
});

const videos = defineCollection({
  loader: glob({ base: "./src/content/videos", pattern: "**/*.md" }),
  schema: z
    .object({
      title: z.string(),
      date: z.coerce.date(),
      description: z.string().optional(),
      youtubeUrl: z
        .string()
        .url()
        .refine((value) => {
          const host = new URL(value).hostname;
          return [
            "youtube.com",
            "www.youtube.com",
            "m.youtube.com",
            "music.youtube.com",
            "youtu.be",
            "www.youtu.be",
          ].includes(host);
        }, "Must be a YouTube URL")
        .optional(),
      videoFile: z
        .string()
        .refine(
          (value) => value.startsWith("/") && !value.startsWith("//"),
          "Local video paths must be site-root paths",
        )
        .optional(),
    })
    .refine((video) => Boolean(video.youtubeUrl) !== Boolean(video.videoFile), {
      message: "Provide either a YouTube URL or a local video file",
      path: ["youtubeUrl"],
    }),
});

export const collections = { journal, videos };
