# experiment-platform

A platform that runs research experiments defined by configs: participants take part, and admins build the experiments and read their data.

## Experiments

**Experiment**:
One study that participants take part in, at its own slug, defined entirely by its config.
_Avoid_: Survey, study (as a term), project

**Config**:
The JSON document that defines an experiment: its registration, tutorial, phases, stimuli and completion.
_Avoid_: Settings, definition

**Phase**:
One stage of an experiment, of one type: stimulus-response, review or timeline.
_Avoid_: Step, stage, page

**Stimulus**:
One item a participant reacts to: a video, an image, an audio clip, a text or a motion.
_Avoid_: Item (alone), trial (outside a timeline phase)

**Motion**:
A stimulus that is an animation for the stick-figure player.
_Avoid_: Animation, mocap file

**Response widget**:
One field of a phase in which a participant gives a response, such as a text, a choice, a timestamp range or an audio recording.
_Avoid_: Input, question, field (that word is for registration)

**Response**:
What a participant saved in one phase, one save at a time: for a stimulus, for a source response in a review phase, or for a trial in a timeline phase.
_Avoid_: Answer (outside a timeline trial), submission

**Skip row**:
A response that records a stimulus left unanswered: the participant declined it at the gatekeeper, or a skip rule passed over it.
_Avoid_: Empty response, null response

**Gatekeeper**:
The question shown above the response widgets that asks whether the participant engages with the stimulus; its initial prompt comes on the first encounter, its subsequent prompt after a saved response.
_Avoid_: Gate question, filter

**Review phase**:
A phase that shows a participant's own responses from an earlier phase, each with its stimulus, and collects new responses about them.
_Avoid_: Recap, second pass

**Timeline phase**:
A phase that runs a fixed list of trials in a per-participant order.
_Avoid_: jsPsych phase

**Trial**:
One step of a timeline phase; the pair is the only kind of trial.
_Avoid_: Stimulus (inside a timeline phase)

**Pair**:
A trial that plays two stimuli side by side, in sync, and asks the participant to choose one.
_Avoid_: Comparison, 2AFC

**Tutorial**:
The guided steps a new participant goes through before the first phase, when the experiment has them.
_Avoid_: Onboarding, intro

## Sessions over time

**Chunk**:
The part of an experiment's stimuli that a participant does in one visit, at its own address.
_Avoid_: Session, part, batch

**Chunk visit**:
One participant's pass through one chunk.
_Avoid_: Session

**Block**:
A group of stimuli inside a chunk; a break screen can come between two blocks.
_Avoid_: Section, set

**Anchor**:
A stimulus that comes back in every chunk, so the same participant rates it more than once.
_Avoid_: Repeat, control item

## People

**Participant**:
A person who registers in an experiment by email and takes part in it.
_Avoid_: Subject, user, respondent

**Registration**:
The form a participant fills in once, before taking part.
_Avoid_: Sign-up, profile

**Admin**:
A person who signs in to the admin dashboard to build experiments and read their data.
_Avoid_: User

**Collaborator**:
An admin with a role on one experiment: owner, editor or viewer.
_Avoid_: Member, team

**Pending invite**:
An invitation for an email address to become a collaborator, which the invitee claims at their next sign-in.
_Avoid_: Invitation link
