/** What the image model is told when a finished picture should change in one respect. */
export const editBrief = (change: string): string =>
	`Edit the attached picture. Change only this: ${change}\n\nKeep everything else exactly as it is: the people, their faces and clothes, the light, the framing and the grain. Return one picture in the same format, without text.`;
